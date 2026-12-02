import { AfterViewInit, Component, ElementRef, OnInit, ViewChild } from '@angular/core';
import { ServiceclientesService } from 'src/app/services/serviceclientes.service';
import { ToastService } from 'src/app/services/toast.service';

@Component({
  selector: 'app-perfil',
  template: `
    <div class="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 class="text-3xl font-extrabold tracking-tight text-zinc-900">Mi perfil</h1>
        <p class="mt-1 text-sm text-zinc-500">Configura tus datos profesionales, tu firma digital y el membrete para constancias y formularios PDF.</p>
      </div>

      <div *ngIf="cargando" class="rounded-2xl border border-zinc-200 bg-white p-10 text-center text-sm text-zinc-500">
        <i class="ph ph-spinner animate-spin text-2xl text-brand-700"></i>
        <p class="mt-2">Cargando perfil…</p>
      </div>

      <ng-container *ngIf="!cargando">
        <!-- Datos personales -->
        <form (ngSubmit)="guardarDatos()" class="rounded-2xl border border-zinc-200/80 bg-white p-6 shadow-sm">
          <h2 class="flex items-center gap-2 text-base font-bold text-zinc-900">
            <i class="ph ph-user-circle text-xl text-brand-700"></i> Datos del profesional
          </h2>
          <div class="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label class="mb-1.5 block text-xs font-semibold text-zinc-600">Nombre *</label>
              <input name="nombre" [(ngModel)]="perfil.nombre" type="text" required
                class="w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-4 focus:ring-brand-600/10" />
            </div>
            <div>
              <label class="mb-1.5 block text-xs font-semibold text-zinc-600">Apellido *</label>
              <input name="apellido" [(ngModel)]="perfil.apellido" type="text" required
                class="w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-4 focus:ring-brand-600/10" />
            </div>
            <div>
              <label class="mb-1.5 block text-xs font-semibold text-zinc-600">Correo electrónico</label>
              <input [value]="perfil.correo" type="email" readonly
                class="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-sm text-zinc-500" />
            </div>
            <div>
              <label class="mb-1.5 block text-xs font-semibold text-zinc-600">Título profesional (aparece en constancias PDF)</label>
              <input name="titulo" [(ngModel)]="perfil.titulo_profesional" type="text" placeholder="Ej. Psicóloga Clínica · Idoneidad 1234"
                class="w-full rounded-xl border border-zinc-300 px-3.5 py-2.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-4 focus:ring-brand-600/10" />
            </div>
          </div>
          <div class="mt-5 flex justify-end">
            <button type="submit" [disabled]="guardando"
              class="inline-flex items-center gap-2 rounded-xl bg-brand-700 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-800 disabled:opacity-60">
              <i class="ph" [ngClass]="guardando ? 'ph-spinner animate-spin' : 'ph-floppy-disk'"></i> Guardar datos
            </button>
          </div>
        </form>

        <!-- Firma digital -->
        <section class="rounded-2xl border border-zinc-200/80 bg-white p-6 shadow-sm">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="flex items-center gap-2 text-base font-bold text-zinc-900">
                <i class="ph ph-pen-nib text-xl text-brand-700"></i> Firma digital
              </h2>
              <p class="mt-0.5 text-xs text-zinc-500">Se incluirá automáticamente al pie de tus constancias e informes PDF.</p>
            </div>
            <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50">
              <i class="ph ph-upload-simple text-base text-brand-700"></i> Subir imagen
              <input type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" (change)="alSubirFirma($event)" />
            </label>
          </div>

          <div *ngIf="perfil.firma_url" class="mt-4 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4">
            <p class="mb-2 text-xs font-semibold text-zinc-500">Firma actual</p>
            <img [src]="perfil.firma_url" alt="Firma digital" class="max-h-24 rounded-lg bg-white p-2 shadow-sm" />
          </div>

          <div class="mt-4">
            <p class="mb-2 text-xs font-semibold text-zinc-600">O dibuja tu firma aquí:</p>
            <div class="overflow-hidden rounded-xl border border-dashed border-zinc-300 bg-white">
              <canvas #canvasFirma width="560" height="160"
                class="block h-40 w-full touch-none cursor-crosshair"
                (pointerdown)="iniciarTrazo($event)"
                (pointermove)="moverTrazo($event)"
                (pointerup)="terminarTrazo()"
                (pointerleave)="terminarTrazo()"></canvas>
            </div>
            <div class="mt-3 flex flex-wrap items-center justify-end gap-2">
              <button type="button" (click)="limpiarCanvas()"
                class="rounded-xl border border-zinc-200 px-3.5 py-2 text-xs font-semibold text-zinc-600 hover:bg-zinc-50">Limpiar</button>
              <button type="button" (click)="guardarFirmaDibujada()" [disabled]="subiendoFirma || !tieneTrazo"
                class="inline-flex items-center gap-1.5 rounded-xl bg-brand-700 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-50">
                <i class="ph" [ngClass]="subiendoFirma ? 'ph-spinner animate-spin' : 'ph-check'"></i> Guardar firma dibujada
              </button>
            </div>
          </div>
        </section>

        <!-- Membrete personalizado -->
        <section class="rounded-2xl border border-zinc-200/80 bg-white p-6 shadow-sm">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="flex items-center gap-2 text-base font-bold text-zinc-900">
                <i class="ph ph-image text-xl text-brand-700"></i> Membrete para PDFs
              </h2>
              <p class="mt-0.5 text-xs text-zinc-500">Se usa en el encabezado de facturas, constancias y formularios PDF.</p>
            </div>
            <label class="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50">
              <i class="ph ph-upload-simple text-base text-brand-700"></i> {{ subiendoMembrete ? 'Subiendo…' : 'Cambiar membrete' }}
              <input type="file" accept="image/png,image/jpeg,image/webp" class="sr-only" (change)="alSubirMembrete($event)" />
            </label>
          </div>
          <div *ngIf="perfil.membrete_url" class="mt-4 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4">
            <div class="mb-2 flex items-center gap-2">
              <span class="text-xs font-semibold text-zinc-500">Membrete asignado</span>
              <span *ngIf="perfil.membrete_predeterminado" class="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700">Membrete oficial de facturas</span>
            </div>
            <img [src]="perfil.membrete_url" alt="Membrete" class="max-h-28 w-auto rounded-lg bg-white p-1 shadow-sm" />
          </div>
        </section>
      </ng-container>
    </div>
  `
})
export class PerfilComponent implements OnInit, AfterViewInit {
  @ViewChild('canvasFirma') canvasRef?: ElementRef<HTMLCanvasElement>;

  cargando = true;
  guardando = false;
  subiendoFirma = false;
  subiendoMembrete = false;
  perfil: any = { nombre: '', apellido: '', correo: '', titulo_profesional: '', firma_url: null, membrete_url: null };

  private dibujando = false;
  tieneTrazo = false;
  private ctx?: CanvasRenderingContext2D | null;

  constructor(private service: ServiceclientesService, private toast: ToastService) {}

  ngOnInit(): void {
    this.service.verPerfil().subscribe({
      next: (r: any) => {
        this.cargando = false;
        if (r?.data) this.perfil = r.data;
        setTimeout(() => this.prepararCanvas(), 0);
      },
      error: () => {
        this.cargando = false;
        this.toast.error('No se pudo cargar tu perfil');
      }
    });
  }

  ngAfterViewInit(): void {
    this.prepararCanvas();
  }

  private prepararCanvas(): void {
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas) return;
    this.ctx = canvas.getContext('2d');
    if (this.ctx) {
      this.ctx.strokeStyle = '#18181B';
      this.ctx.lineWidth = 2.5;
      this.ctx.lineCap = 'round';
      this.ctx.lineJoin = 'round';
    }
  }

  private pos(e: PointerEvent) {
    const c = this.canvasRef!.nativeElement;
    const rect = c.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * c.width,
      y: ((e.clientY - rect.top) / rect.height) * c.height,
    };
  }

  iniciarTrazo(e: PointerEvent): void {
    if (!this.ctx) this.prepararCanvas();
    if (!this.ctx || !this.canvasRef) return;
    this.dibujando = true;
    this.tieneTrazo = true;
    const { x, y } = this.pos(e);
    this.ctx.beginPath();
    this.ctx.moveTo(x, y);
  }

  moverTrazo(e: PointerEvent): void {
    if (!this.dibujando || !this.ctx) return;
    const { x, y } = this.pos(e);
    this.ctx.lineTo(x, y);
    this.ctx.stroke();
  }

  terminarTrazo(): void {
    this.dibujando = false;
  }

  limpiarCanvas(): void {
    const c = this.canvasRef?.nativeElement;
    if (!c || !this.ctx) return;
    this.ctx.clearRect(0, 0, c.width, c.height);
    this.tieneTrazo = false;
  }

  guardarDatos(): void {
    if (this.guardando) return;
    this.guardando = true;
    this.service.actualizarPerfil({
      nombre: this.perfil.nombre,
      apellido: this.perfil.apellido,
      titulo_profesional: this.perfil.titulo_profesional,
    }).subscribe({
      next: (r: any) => {
        this.guardando = false;
        if (r?.data) {
          this.perfil = r.data;
          localStorage.setItem('nombre', r.data.nombre || '');
          localStorage.setItem('apellido', r.data.apellido || '');
        }
        this.toast.success('Perfil actualizado');
      },
      error: (err) => {
        this.guardando = false;
        this.toast.error(err?.error?.message || 'No se pudo guardar el perfil');
      }
    });
  }

  alSubirFirma(e: Event): void {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.subiendoFirma = true;
    this.service.subirFirmaPerfil(file).subscribe({
      next: (r: any) => {
        this.subiendoFirma = false;
        if (r?.data) this.perfil = r.data;
        this.toast.success('Firma digital actualizada');
      },
      error: (err) => {
        this.subiendoFirma = false;
        this.toast.error(err?.error?.message || 'No se pudo subir la firma');
      }
    });
    input.value = '';
  }

  guardarFirmaDibujada(): void {
    const c = this.canvasRef?.nativeElement;
    if (!c || !this.tieneTrazo || this.subiendoFirma) return;
    this.subiendoFirma = true;
    c.toBlob((blob) => {
      if (!blob) {
        this.subiendoFirma = false;
        return;
      }
      const file = new File([blob], 'firma.png', { type: 'image/png' });
      this.service.subirFirmaPerfil(file).subscribe({
        next: (r: any) => {
          this.subiendoFirma = false;
          if (r?.data) this.perfil = r.data;
          this.limpiarCanvas();
          this.toast.success('Firma digital guardada');
        },
        error: (err) => {
          this.subiendoFirma = false;
          this.toast.error(err?.error?.message || 'No se pudo guardar la firma');
        }
      });
    }, 'image/png');
  }

  alSubirMembrete(e: Event): void {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.subiendoMembrete = true;
    this.service.subirMembretePerfil(file).subscribe({
      next: (r: any) => {
        this.subiendoMembrete = false;
        if (r?.data) this.perfil = r.data;
        this.toast.success('Membrete actualizado');
      },
      error: (err) => {
        this.subiendoMembrete = false;
        this.toast.error(err?.error?.message || 'No se pudo subir el membrete');
      }
    });
    input.value = '';
  }
}
