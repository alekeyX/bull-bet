import { ChangeDetectionStrategy, Component, type ElementRef, effect, input, viewChild } from '@angular/core';
import { toCanvas } from 'qrcode';

@Component({
  selector: 'app-qr-code',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: inline-block; padding: 10px; border-radius: 14px; background: #fbf3e3; line-height: 0; }
    canvas { max-width: 100%; height: auto !important; }
  `,
  template: `<canvas #canvas role="img" [attr.aria-label]="label()"></canvas>`,
})
export class QrCodeComponent {
  readonly data = input.required<string>();
  readonly label = input('Código QR');
  readonly size = input(260);

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  constructor() {
    effect(() => {
      void toCanvas(this.canvas().nativeElement, this.data(), {
        width: this.size(),
        margin: 1,
        errorCorrectionLevel: 'M',
        color: { dark: '#1b120bff', light: '#fbf3e3ff' },
      });
    });
  }
}
