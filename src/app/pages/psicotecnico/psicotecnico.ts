import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { Sidebar } from '../../core/components/sidebar/sidebar';
import { Anticipacion } from './anticipacion/anticipacion';
import { Coordinacion } from './coordinacion/coordinacion';
import { HudItem } from './psicotecnico.shared';

export type PsicotecnicoMode = 'coordinacion' | 'anticipacion';

/** Page shell: header, test switch and the selected test. */
@Component({
  selector: 'app-psicotecnico',
  imports: [Sidebar, Coordinacion, Anticipacion],
  templateUrl: './psicotecnico.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Psicotecnico {
  protected readonly modes: { id: PsicotecnicoMode; label: string; icon: string }[] = [
    { id: 'coordinacion', label: 'Coordinación', icon: 'conversion_path' },
    { id: 'anticipacion', label: 'Anticipación', icon: 'timer' },
  ];

  protected readonly sidebarOpen = signal(false);
  protected readonly mode = signal<PsicotecnicoMode>('coordinacion');
  protected readonly muted = signal(false);
  protected readonly hud = signal<HudItem[]>([]);

  protected selectMode(mode: PsicotecnicoMode, event: MouseEvent): void {
    this.mode.set(mode);
    // After a mouse or touch click, let Space reach the game instead of this button.
    // Keyboard users (detail 0) keep their focus here.
    if (event.detail > 0) (event.currentTarget as HTMLElement).blur();
  }
}
