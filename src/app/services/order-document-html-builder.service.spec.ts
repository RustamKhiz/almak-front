import { BackendOrderStatus } from '../types/order.types';
import { BackendMolding, BackendOrder } from './order-api.types';
import { OrderDocumentHtmlBuilderService } from './order-document-html-builder.service';
import { OrderPrintService } from './order-print.service';
import { OrderMapper } from './order.mapper';

describe('OrderDocumentHtmlBuilderService', () => {
  const baseOrder: BackendOrder = {
    id: 1,
    customer: '',
    phone: '',
    date: '2026-11-30',
    price: 100,
    prepayment: 0,
    discount: 0,
    needsDelivery: false,
    deliveryAddress: '',
    comment: '',
    status: BackendOrderStatus.Accepted,
    isPaid: false,
  };
  const options = {
    showPrices: true,
    showTotals: true,
    showDiscount: false,
    showPayments: false,
    showCustomerInfo: false,
    showDeliveryInfo: false,
    showComments: false,
    showSignatures: false,
    showSupplier: false,
  };

  it('prints all frame pieces and charges only for extras', () => {
    const included: BackendMolding = {
      id: 1,
      order_id: 1,
      frameSetCount: 6,
      frameBoxCount: 0,
      frameCount: 6,
      framePrice: 100,
      color: 'Белый',
      platbandType: 'oval',
      platbandPrice: 0,
      platbandCount: 0,
      rebateBarCount: 0,
    };
    const order = new OrderMapper().toCreatePayload({
      ...baseOrder,
      moldings: [
        included,
        { ...included, id: 2, frameSetCount: 5, frameBoxCount: 1 },
        { ...included, id: 3, frameSetCount: 0, frameCount: 0 },
      ],
    });
    const builder = new OrderDocumentHtmlBuilderService();
    const documents = [
      builder.buildOrderHtml(1, order),
      builder.buildCustomOrderHtml(1, order, {
        ...options,
        selectedItemKeys: ['molding:1', 'molding:2', 'molding:3'],
      }),
    ];

    for (const html of documents) {
      const parsed = new DOMParser().parseFromString(html, 'text/html');
      const rows = Array.from(parsed.querySelectorAll('tr'))
        .filter((row) => row.cells[2]?.textContent === 'Коробка')
        .map((row) =>
          Array.from(row.cells)
            .slice(-3)
            .map((cell) => cell.textContent),
        );
      expect(rows).toEqual([
        ['6', '100 ₽', '0 ₽'],
        ['6', '100 ₽', '100 ₽'],
      ]);
    }
  });

  it('fits the specification and its amounts on portrait A4 for every set of optional columns', () => {
    const order = new OrderMapper().toCreatePayload({
      ...baseOrder,
      extensions: [
        {
          id: 1,
          order_id: 1,
          color: 'Белый',
          width: 39,
          height: 210,
          count: 1,
          supplier: 'Поставщик',
          comment: 'Комментарий к позиции',
          price: 1_234_567.89,
          totalArea: 10,
        },
      ],
    });
    const builder = new OrderDocumentHtmlBuilderService();
    const frame = document.createElement('iframe');
    frame.style.width = '194mm'; // A4 minus two 8 mm page margins.
    frame.style.height = '281mm';
    document.body.append(frame);
    try {
      const doc = frame.contentDocument!;
      for (const showPrices of [false, true]) {
        for (const showComments of [false, true]) {
          for (const showSupplier of [false, true]) {
            const settings = { ...options, showPrices, showComments, showSupplier, selectedItemKeys: ['extension:1'] };
            doc.open();
            doc.write(builder.buildCustomOrderHtml(1, order, settings));
            doc.close();
            const table = doc.querySelector('thead')!.closest('table')!;
            const page = doc.querySelector<HTMLElement>('.doc')!;
            const pageStyle = frame.contentWindow!.getComputedStyle(page);
            const contentRight =
              page.getBoundingClientRect().right - parseFloat(pageStyle.paddingRight) - page.clientLeft;
            expect(table.getBoundingClientRect().right)
              .withContext(JSON.stringify(settings))
              .toBeLessThanOrEqual(contentRight + 1);
            const amounts = table.querySelectorAll('td.money');
            expect(amounts.length).toBe(showPrices ? 2 : 0);
            for (const amount of amounts) {
              const range = doc.createRange();
              range.selectNodeContents(amount);
              const cell = amount.getBoundingClientRect();
              for (const line of Array.from(range.getClientRects())) {
                expect(line.left).toBeGreaterThanOrEqual(cell.left);
                expect(line.right).toBeLessThanOrEqual(cell.right);
              }
            }
          }
        }
      }
    } finally {
      frame.remove();
    }
  });

  it('wraps extension and paneling sizes inside the column and keeps the print button above the order', () => {
    const sizes = [39, 38, 37, 36, 35, 34].map((width) => ({ width, height: 210, quantity: 2 }));
    const item = { id: 1, order_id: 1, color: 'Белый', width: 39, height: 210, sizes, price: 100, count: 1 };
    const order = new OrderMapper().toCreatePayload({ ...baseOrder, extensions: [item], panelings: [item] });
    const builder = new OrderDocumentHtmlBuilderService();
    const printOptions = { ...options, showComments: true, selectedItemKeys: ['extension:1', 'paneling:1'] };
    const frame = document.createElement('iframe');
    frame.style.width = '730px';
    document.body.append(frame);
    try {
      const popup = frame.contentWindow!;
      spyOn(window, 'open').and.returnValue(popup);
      spyOn(popup, 'focus');
      spyOn(popup, 'print');
      const printer = new OrderPrintService();
      for (const html of [builder.buildOrderHtml(1, order), builder.buildCustomOrderHtml(1, order, printOptions)]) {
        printer.printHtml(html);
        const doc = popup.document;
        const button = doc.querySelector('button')!;
        expect(button.getBoundingClientRect().bottom).toBeLessThanOrEqual(
          doc.querySelector('h1')!.getBoundingClientRect().top,
        );
        const rows = Array.from(doc.querySelectorAll('tr')).filter((row) =>
          ['Доборы', 'Обшивка'].includes(row.cells[1]?.textContent ?? ''),
        );
        expect(rows.length).toBe(2);
        for (const row of rows) {
          const cell = row.cells[3];
          const range = doc.createRange();
          range.selectNodeContents(cell);
          const lines = Array.from(range.getClientRects());
          expect(lines.length).toBeGreaterThan(1);
          for (const line of lines) {
            expect(line.right).toBeLessThanOrEqual(cell.getBoundingClientRect().right);
          }
        }
        button.click();
      }
      expect(popup.print).toHaveBeenCalledTimes(2);
    } finally {
      frame.remove();
    }
  });
});
