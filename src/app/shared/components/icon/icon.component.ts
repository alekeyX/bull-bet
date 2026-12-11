import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type IconName =
  | 'bull' | 'coin' | 'trophy' | 'hat' | 'home' | 'ticket' | 'flag' | 'podium' | 'timer'
  | 'lock' | 'users' | 'plus' | 'check' | 'close' | 'qr' | 'refresh' | 'share' | 'copy'
  | 'settings' | 'list' | 'logout' | 'tv' | 'alert' | 'star' | 'trash' | 'edit' | 'info';

/** Iconografía propia (trazo 24×24) con temática de rodeo y casino. */
@Component({
  selector: 'app-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'icon', '[style.width.px]': 'size()', '[style.height.px]': 'size()' },
  styles: `
    :host { display: inline-flex; flex: none; line-height: 0; }
    svg { width: 100%; height: 100%; }
  `,
  template: `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" [attr.stroke-width]="stroke()"
         stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
      @switch (name()) {
        @case ('bull') {
          <svg:path d="M3.5 4.5c0 3.2 2 5.2 4.8 5.4" />
          <svg:path d="M20.5 4.5c0 3.2-2 5.2-4.8 5.4" />
          <svg:path d="M7.4 9.6h9.2l-1.3 8a3.3 3.3 0 0 1-3.2 2.8h-.2a3.3 3.3 0 0 1-3.2-2.8z" />
          <svg:path d="M7.6 10.6 4.4 12l3.5 1.1M16.4 10.6l3.2 1.4-3.5 1.1" />
          <svg:path d="M10 13.2h.01M14 13.2h.01M10.8 17.6h.01M13.2 17.6h.01" stroke-width="2.4" />
        }
        @case ('coin') {
          <svg:circle cx="12" cy="12" r="8.5" />
          <svg:circle cx="12" cy="12" r="5.6" />
          <svg:path d="M12 9.6v4.8" />
        }
        @case ('trophy') {
          <svg:path d="M8 4h8v5.2a4 4 0 0 1-8 0z" />
          <svg:path d="M8 6H5.2a2.6 2.6 0 0 0 2.9 4M16 6h2.8a2.6 2.6 0 0 1-2.9 4" />
          <svg:path d="M12 13.2V17M9 20h6M10 17h4l.6 3H9.4z" />
        }
        @case ('hat') {
          <svg:path d="M2.8 14.6c2.6 2.4 15.8 2.4 18.4 0" />
          <svg:path d="M6.8 15.4 8 8.4c.2-1.3 1.7-1.9 2.7-1.1l1.3 1 1.3-1c1-.8 2.5-.2 2.7 1.1l1.2 7" />
          <svg:path d="M7.6 12.6c2.8.9 6 .9 8.8 0" />
        }
        @case ('home') {
          <svg:path d="M4 11 12 4l8 7" />
          <svg:path d="M6 9.6V20h12V9.6M10 20v-5h4v5" />
        }
        @case ('ticket') {
          <svg:path d="M3.5 7h17v3a2 2 0 0 0 0 4v3h-17v-3a2 2 0 0 0 0-4z" />
          <svg:path d="M14 7v2M14 11v2M14 15v2" />
        }
        @case ('flag') {
          <svg:path d="M5 21V4" />
          <svg:path d="M5 4.5h11.5l-2.2 4 2.2 4H5" />
        }
        @case ('podium') {
          <svg:path d="M3 20h18M9 20V9h6v11M3 20v-7h6M15 20v-4.5h6V20" />
          <svg:path d="M12 3.2l.9 1.8 2 .3-1.5 1.4.4 2L12 7.8l-1.8.9.4-2-1.5-1.4 2-.3z" />
        }
        @case ('timer') {
          <svg:circle cx="12" cy="13.5" r="7.2" />
          <svg:path d="M12 10v3.5l2.4 1.6M9.5 3h5M12 3v3.3" />
        }
        @case ('lock') {
          <svg:rect x="5" y="10.5" width="14" height="9.5" rx="2" />
          <svg:path d="M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.2v2.2" />
        }
        @case ('users') {
          <svg:circle cx="9" cy="8" r="3.2" />
          <svg:path d="M3.4 19.5a5.6 5.6 0 0 1 11.2 0M15.6 5.1a3.1 3.1 0 0 1 0 5.8M17.2 14a5.1 5.1 0 0 1 3.4 5.5" />
        }
        @case ('plus') {
          <svg:path d="M12 5v14M5 12h14" />
        }
        @case ('check') {
          <svg:path d="m5 12.5 4.5 4.5L19 7.5" />
        }
        @case ('close') {
          <svg:path d="M6 6l12 12M18 6 6 18" />
        }
        @case ('qr') {
          <svg:rect x="4" y="4" width="6" height="6" rx="1" />
          <svg:rect x="14" y="4" width="6" height="6" rx="1" />
          <svg:rect x="4" y="14" width="6" height="6" rx="1" />
          <svg:path d="M14 14h2.5v2.5H14zM18.5 18.5H20V20h-1.5zM14 19.5h2M19.5 14v2.5" />
        }
        @case ('refresh') {
          <svg:path d="M20 11.5A8 8 0 0 0 6.3 6.3L4 8.5M4 4v4.5h4.5M4 12.5a8 8 0 0 0 13.7 5.2L20 15.5M20 20v-4.5h-4.5" />
        }
        @case ('share') {
          <svg:circle cx="18" cy="5.5" r="2.5" />
          <svg:circle cx="6" cy="12" r="2.5" />
          <svg:circle cx="18" cy="18.5" r="2.5" />
          <svg:path d="m8.2 10.8 7.6-4.1M8.2 13.2l7.6 4.1" />
        }
        @case ('copy') {
          <svg:rect x="8.5" y="8.5" width="11" height="11" rx="2" />
          <svg:path d="M15.5 8.5V6a1.5 1.5 0 0 0-1.5-1.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5" />
        }
        @case ('settings') {
          <svg:circle cx="12" cy="12" r="3" />
          <svg:path d="M12 2.8v2.4M12 18.8v2.4M4.2 7.5l2.1 1.2M17.7 15.3l2.1 1.2M4.2 16.5l2.1-1.2M17.7 8.7l2.1-1.2" />
          <svg:circle cx="12" cy="12" r="6.6" />
        }
        @case ('list') {
          <svg:path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01" />
        }
        @case ('logout') {
          <svg:path d="M14.5 4.5H18a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5h-3.5M10 8l-4 4 4 4M6 12h10" />
        }
        @case ('tv') {
          <svg:rect x="3" y="5" width="18" height="12.5" rx="2" />
          <svg:path d="M8.5 21h7M12 17.5V21" />
        }
        @case ('alert') {
          <svg:path d="M12 4 2.8 19.5h18.4z" />
          <svg:path d="M12 10v4.2M12 17h.01" />
        }
        @case ('star') {
          <svg:path d="m12 3.5 2.6 5.3 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.7 1-5.8-4.3-4.1 5.9-.8z" />
        }
        @case ('trash') {
          <svg:path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 12.5h9l1-12.5M10 11v5M14 11v5" />
        }
        @case ('edit') {
          <svg:path d="M4.5 19.5h4l10-10-4-4-10 10zM13 7l4 4" />
        }
        @case ('info') {
          <svg:circle cx="12" cy="12" r="8.5" />
          <svg:path d="M12 11v5.5M12 7.8h.01" />
        }
      }
    </svg>
  `,
})
export class IconComponent {
  readonly name = input.required<IconName>();
  readonly size = input(20);
  readonly stroke = input(1.8);
}
