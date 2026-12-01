import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { PrintConstructorOptions } from '../common/dialogs/print-constructor-dialog/print-constructor.types';
import { OrderCreatePayload } from '../types/order.types';
import { CoreService } from './core.service';
import { OrderDocumentHtmlBuilderService } from './order-document-html-builder.service';

@Injectable({ providedIn: 'root' })
export class OrderPdfPreviewService {
  private readonly http = inject(HttpClient);
  private readonly core = inject(CoreService);
  private readonly builder = inject(OrderDocumentHtmlBuilderService);

  async render(orderId: number, order: OrderCreatePayload, options: PrintConstructorOptions): Promise<Blob> {
    const html = this.builder.buildCustomOrderHtml(orderId, order, options, true);
    const desktop = window.almakDesktop;
    if (desktop?.renderPrintPreview) {
      const encoded = await desktop.renderPrintPreview(html);
      const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
      return new Blob([bytes], { type: 'application/pdf' });
    }

    const logo = await firstValueFrom(
      this.http.get(new URL('logo-bw.jpg', document.baseURI).href, { responseType: 'arraybuffer' }),
    );
    const encodedLogo = btoa(String.fromCharCode(...new Uint8Array(logo)));
    const pdf = await firstValueFrom(
      this.http.post(
        `${this.core.apiBaseUrl}/orders/print-preview`,
        html.replace('src="almak-print-logo.jpg"', `src="data:image/jpeg;base64,${encodedLogo}"`),
        { headers: { 'Content-Type': 'text/html; charset=utf-8' }, responseType: 'blob', timeout: 30_000 },
      ),
    );
    if (pdf.type !== 'application/pdf' || (await pdf.slice(0, 5).text()) !== '%PDF-') {
      throw new Error('Invalid PDF response');
    }
    return pdf;
  }
}
