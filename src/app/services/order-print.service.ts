import { Injectable } from '@angular/core';

@Injectable({
  providedIn: 'root',
})
export class OrderPrintService {
  private get isElectron(): boolean {
    return navigator.userAgent.includes('Electron');
  }

  printHtml(html: string): void {
    const popup = window.open('', '_blank', 'width=1000,height=800');
    if (!popup) {
      return;
    }

    popup.document.open();
    popup.document.write(html);
    popup.document.close();
    this.addPrintToolbar(popup);

    if (this.isElectron) {
      popup.focus();
      return;
    }

    const print = () => {
      popup.focus();
      popup.print();
    };

    const images = Array.from(popup.document.images);
    if (!images.length) {
      popup.setTimeout(print, 100);
      return;
    }

    let settledCount = 0;
    const markSettled = () => {
      settledCount += 1;
      if (settledCount === images.length) {
        popup.setTimeout(print, 100);
      }
    };

    images.forEach((image) => {
      if (image.complete) {
        markSettled();
        return;
      }

      image.addEventListener('load', markSettled, { once: true });
      image.addEventListener('error', markSettled, { once: true });
    });
  }

  private addPrintToolbar(popup: Window): void {
    const doc = popup.document;
    const style = doc.createElement('style');
    style.textContent = `
      .print-toolbar { padding: 8px 12px; text-align: right; }
      .print-toolbar button { padding: 10px 20px; font: 14px sans-serif; cursor: pointer; background: #1976d2; color: white; border: 0; border-radius: 4px; }
      @media print { .print-toolbar { display: none; } }
    `;
    doc.head.append(style);

    const toolbar = doc.createElement('div');
    toolbar.className = 'print-toolbar';
    const button = doc.createElement('button');
    button.type = 'button';
    button.textContent = '🖨 Напечатать';
    button.addEventListener('click', () => popup.print());
    toolbar.append(button);
    doc.body.prepend(toolbar);
  }
}
