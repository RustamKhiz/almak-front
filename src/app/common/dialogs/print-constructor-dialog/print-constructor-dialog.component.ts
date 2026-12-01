import { DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { OrderPdfPreviewService } from '../../../services/order-pdf-preview.service';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import {
  getCapitalTotal,
  getExtensionTotal,
  getHardwareTotal,
  getInteriorDoorTotal,
  getMoldingTotal,
  getPanelingTotal,
  getSkirtingTotal,
} from '../../utils/order-calculations';
import {
  PrintConstructorDialogData,
  PrintConstructorDialogResult,
  PrintableOrderItem,
  PrintPreset,
} from './print-constructor.types';
import { ENTRANCE_DOOR_OPENING_LABELS } from '../../constants/entrance-door-catalog';
import { DraggableDialogTitleComponent } from '../draggable-dialog-title/draggable-dialog-title.component';

@Component({
  selector: 'app-print-constructor-dialog',
  imports: [DraggableDialogTitleComponent, DecimalPipe, MatButtonModule, MatCheckboxModule, MatDialogModule],
  templateUrl: './print-constructor-dialog.component.html',
  styleUrl: './print-constructor-dialog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PrintConstructorDialogComponent {
  private readonly dialogRef = inject(MatDialogRef<PrintConstructorDialogComponent, PrintConstructorDialogResult>);
  protected readonly data = inject<PrintConstructorDialogData>(MAT_DIALOG_DATA);
  private readonly pdf = inject(OrderPdfPreviewService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly previewUrl = signal<SafeResourceUrl | null>(null);
  protected readonly previewBusy = signal(false);
  protected readonly previewError = signal('');
  private objectUrl?: string;

  constructor() {
    this.destroyRef.onDestroy(() => this.closePreview());
  }

  protected readonly items = this.buildItems();
  protected readonly selectedKeys = signal<ReadonlySet<string>>(new Set(this.items.map((item) => item.key)));
  protected readonly showPrices = signal(true);
  protected readonly showTotals = signal(true);
  protected readonly showDiscount = signal(true);
  protected readonly showPayments = signal(true);
  protected readonly showCustomerInfo = signal(true);
  protected readonly showDeliveryInfo = signal(true);
  protected readonly showComments = signal(true);
  protected readonly showSignatures = signal(true);
  protected readonly showSupplier = signal(false);

  protected readonly presets: readonly PrintPreset[] = [
    {
      id: 'full',
      label: 'Полный документ',
      description: 'Все товары, цены, итоги, клиент, доставка, комментарии и подписи.',
      options: this.getFullOptions(),
    },
    {
      id: 'production',
      label: 'Для производства',
      description: 'Товары, размеры, цвет/покрытие и комментарии без клиента и цен.',
      options: {
        ...this.getFullOptions(),
        showPrices: false,
        showTotals: false,
        showDiscount: false,
        showPayments: false,
        showCustomerInfo: false,
        showDeliveryInfo: false,
        showSignatures: false,
      },
    },
    {
      id: 'delivery',
      label: 'Для доставки',
      description: 'Клиент, телефон, адрес и товары без цен.',
      options: {
        ...this.getFullOptions(),
        showPrices: false,
        showTotals: false,
        showDiscount: false,
        showPayments: false,
        showComments: false,
        showSignatures: false,
      },
    },
  ];

  protected readonly selectedCount = computed(() => this.selectedKeys().size);
  protected readonly selectedTotal = computed(() =>
    this.items.reduce((sum, item) => (this.selectedKeys().has(item.key) ? sum + item.total : sum), 0),
  );
  protected readonly allSelected = computed(
    () => this.items.length > 0 && this.selectedKeys().size === this.items.length,
  );
  protected readonly someSelected = computed(() => this.selectedKeys().size > 0 && !this.allSelected());

  protected applyPreset(preset: PrintPreset): void {
    this.showPrices.set(preset.options.showPrices);
    this.showTotals.set(preset.options.showTotals);
    this.showDiscount.set(preset.options.showDiscount);
    this.showPayments.set(preset.options.showPayments);
    this.showCustomerInfo.set(preset.options.showCustomerInfo);
    this.showDeliveryInfo.set(preset.options.showDeliveryInfo);
    this.showComments.set(preset.options.showComments);
    this.showSignatures.set(preset.options.showSignatures);
    this.selectAll();
  }

  protected toggleSupplier(checked: boolean): void {
    this.showSupplier.set(checked);
  }

  protected togglePrices(checked: boolean): void {
    this.showPrices.set(checked);
    if (!checked) {
      this.showTotals.set(false);
      this.showDiscount.set(false);
      this.showPayments.set(false);
    }
  }

  protected toggleTotals(checked: boolean): void {
    this.showTotals.set(checked);
    if (!checked) {
      this.showDiscount.set(false);
      this.showPayments.set(false);
    }
  }

  protected toggleItem(key: string, checked: boolean): void {
    const next = new Set(this.selectedKeys());
    if (checked) {
      next.add(key);
    } else {
      next.delete(key);
    }
    this.selectedKeys.set(next);
  }

  protected toggleAll(checked: boolean): void {
    if (checked) {
      this.selectAll();
      return;
    }
    this.selectedKeys.set(new Set());
  }

  protected isSelected(key: string): boolean {
    return this.selectedKeys().has(key);
  }

  protected close(action: 'print' | 'download'): void {
    this.dialogRef.close({ action, options: this.getOptions() });
  }

  protected async openPreview(): Promise<void> {
    if (this.previewBusy() || !this.selectedCount()) return;
    this.previewBusy.set(true);
    this.previewError.set('');
    try {
      const file = await this.pdf.render(this.data.orderId, this.data.order, this.getOptions());
      if (this.destroyRef.destroyed) return;
      this.objectUrl = URL.createObjectURL(file);
      this.previewUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(this.objectUrl));
    } catch (error) {
      if (!this.destroyRef.destroyed) {
        this.previewError.set(
          error instanceof HttpErrorResponse && error.status === 429
            ? 'Сейчас формируется другой документ. Попробуйте ещё раз.'
            : 'Не удалось сформировать PDF. Попробуйте ещё раз.',
        );
      }
    } finally {
      this.previewBusy.set(false);
    }
  }

  protected closePreview(): void {
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = undefined;
    this.previewUrl.set(null);
  }

  private getOptions(): PrintConstructorDialogResult['options'] {
    return {
      selectedItemKeys: [...this.selectedKeys()],
      showPrices: this.showPrices(),
      showTotals: this.showPrices() && this.showTotals(),
      showDiscount: this.showPrices() && this.showTotals() && this.showDiscount(),
      showPayments: this.showPrices() && this.showTotals() && this.showPayments(),
      showCustomerInfo: this.showCustomerInfo(),
      showDeliveryInfo: this.showDeliveryInfo(),
      showComments: this.showComments(),
      showSignatures: this.showSignatures(),
      showSupplier: this.showSupplier(),
    };
  }

  private selectAll(): void {
    this.selectedKeys.set(new Set(this.items.map((item) => item.key)));
  }

  private getFullOptions(): Omit<PrintConstructorDialogResult['options'], 'selectedItemKeys'> {
    return {
      showPrices: true,
      showTotals: true,
      showDiscount: true,
      showPayments: true,
      showCustomerInfo: true,
      showDeliveryInfo: true,
      showComments: true,
      showSignatures: true,
      showSupplier: false,
    };
  }

  private buildItems(): readonly PrintableOrderItem[] {
    const order = this.data.order;
    return [
      ...order.interiorDoors.map((item) => ({
        key: `interiorDoor:${item.id}`,
        type: 'interiorDoor' as const,
        typeLabel: 'Межкомнатная дверь',
        title: item.model,
        summary: `${item.width}x${item.height}, цвет ${item.color}${this.getSupplierSummary(item.supplier)}`,
        total: getInteriorDoorTotal(item),
      })),
      ...order.entranceDoors.map((item) => ({
        key: `entranceDoor:${item.id}`,
        type: 'entranceDoor' as const,
        typeLabel: 'Входная дверь',
        title: item.model,
        summary: `${item.width}x${item.height}, цвет ${item.color}, открывание ${(ENTRANCE_DOOR_OPENING_LABELS[item.opening] ?? 'Левое').toLowerCase()}${this.getSupplierSummary(item.supplier)}`,
        total: item.price * item.count,
      })),
      ...order.moldings.map((item) => ({
        key: `molding:${item.id}`,
        type: 'molding' as const,
        typeLabel: 'Погонаж',
        title: item.color,
        summary: `Коробка ${item.frameCount} шт., наличник ${item.platbandCount} шт., притвор ${item.rebateBarCount} шт.${this.getSupplierSummary(item.supplier)}`,
        total: getMoldingTotal(item),
      })),
      ...order.extensions.map((item) => ({
        key: `extension:${item.id}`,
        type: 'extension' as const,
        typeLabel: 'Доборы',
        title: item.color,
        summary: `${this.formatExtensionSizes(item)}, ${item.quantityPerSet} шт., ${item.totalArea} м2${this.getSupplierSummary(item.supplier)}`,
        total: getExtensionTotal(item),
      })),
      ...order.capitals.map((item) => ({
        key: `capital:${item.id}`,
        type: 'capital' as const,
        typeLabel: 'Капитель',
        title: item.name,
        summary: `${item.width}x${item.height}, цвет ${item.color}${this.getSupplierSummary(item.supplier)}`,
        total: getCapitalTotal(item),
      })),
      ...order.hardwares.map((item) => ({
        key: `hardware:${item.id}`,
        type: 'hardware' as const,
        typeLabel: 'Фурнитура',
        title: item.handleModel ? `Ручка ${item.handleModel}` : 'Фурнитура',
        summary: `${item.handleColor ? `Цвет ручки ${item.handleColor}` : 'Комплект фурнитуры'}${this.getSupplierSummary(item.supplier)}`,
        total: getHardwareTotal(item),
      })),
      ...order.panelings.map((item) => ({
        key: `paneling:${item.id}`,
        type: 'paneling' as const,
        typeLabel: 'Обшивка',
        title: item.color,
        summary: `${item.totalArea} м2${this.getSupplierSummary(item.supplier)}`,
        total: getPanelingTotal(item),
      })),
      ...order.skirtings.map((item) => ({
        key: `skirting:${item.id}`,
        type: 'skirting' as const,
        typeLabel: 'Плинтус',
        title: item.model || 'Плинтус',
        summary: `${item.color}, ${item.height} мм, ${Number((item.length * item.count).toFixed(2))} м${this.getSupplierSummary(item.supplier)}`,
        total: getSkirtingTotal(item),
      })),
    ];
  }

  private getSupplierSummary(supplier: string): string {
    return supplier ? `, поставщик ${supplier}` : ', поставщик не указан';
  }

  private formatExtensionSizes(item: {
    sizes: readonly { width: number; height: number; quantity: number }[];
  }): string {
    return item.sizes.map((size) => `${size.width}x${size.height}x${size.quantity}`).join('; ');
  }
}
