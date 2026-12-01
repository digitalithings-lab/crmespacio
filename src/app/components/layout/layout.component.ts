import { Component, OnDestroy, OnInit } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { Subscription, filter } from 'rxjs';
import { AuthService } from 'src/app/services/auth.service';
import { ServiceclientesService } from 'src/app/services/serviceclientes.service';
import { OpcionCliente, opcionesCliente } from 'src/app/utils/tipos';

@Component({
  selector: 'app-layout',
  templateUrl: './layout.component.html',
  styleUrls: ['./layout.component.css']
})
export class LayoutComponent implements OnInit, OnDestroy {
  public nombre = localStorage.getItem('nombre')
  public apellido = localStorage.getItem('apellido')
  public correo = localStorage.getItem('correo')
 
  // Búsqueda rápida de clientes en la barra superior
  public busqueda = ''
  public buscando = false
  private opciones: OpcionCliente[] | null = null
  private sub?: Subscription
  private timerNotif?: any

  // Notificaciones de la campanita (agendas nuevas y canceladas)
  public notifAbierta = false
  public cargandoNotif = false
  public notificaciones: { clave: string; tipo: 'nueva' | 'cancelada'; paciente: string; fecha: string; vista: boolean }[] = []
  private vistasNotif = new Set<string>(JSON.parse(localStorage.getItem('ev_notif_vistas') || '[]'))

  constructor(private router: Router, private auth: AuthService, private clientes: ServiceclientesService) {}

  alEnfocarBusqueda() {
    this.buscando = true
    if (this.opciones === null) {
      this.opciones = []
      this.clientes.listarClientes().subscribe({ next: (r) => (this.opciones = opcionesCliente(r.data ?? [])), error: () => (this.opciones = null) })
    }
  }

  get resultados(): OpcionCliente[] {
    const norm = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    const q = norm(this.busqueda.trim())
    const todas = this.opciones ?? []
    return (q ? todas.filter(o => norm(o.etiqueta).includes(q)) : todas).slice(0, 8)
  }

  irACliente(o: OpcionCliente) {
    this.busqueda = ''
    this.buscando = false
    this.router.navigate(['/clientes', o.valor])
  }

  ngOnInit(): void {
    // En el teléfono el menú se cierra solo al llegar a otra página
    this.sub = this.router.events.pipe(filter(e => e instanceof NavigationEnd)).subscribe(() => {
      this.cerrarMenu()
      this.notifAbierta = false
    })
    this.cargarNotificaciones()
    this.timerNotif = setInterval(() => this.cargarNotificaciones(), 120_000)
  }

  ngOnDestroy(): void {
    this.sub?.unsubscribe()
    if (this.timerNotif) clearInterval(this.timerNotif)
  }

  get notifSinLeer(): number {
    return this.notificaciones.filter(n => !n.vista).length
  }

  alternarNotif() {
    this.notifAbierta = !this.notifAbierta
    if (this.notifAbierta) this.cargarNotificaciones()
  }

  cargarNotificaciones() {
    const ahora = new Date()
    const desde = new Date(ahora.getTime() - 14 * 86_400_000)
    const hasta = new Date(ahora.getTime() + 45 * 86_400_000)
    this.cargandoNotif = this.notificaciones.length === 0
    this.clientes.obtenerAgenda(desde, hasta).subscribe({
      next: (resp: any) => {
        this.cargandoNotif = false
        const citas: any[] = resp?.data ?? []
        const items: { clave: string; tipo: 'nueva' | 'cancelada'; paciente: string; fecha: string; vista: boolean; orden: number }[] = []
        for (const c of citas) {
          if (c.status !== 'REQUESTED' && c.status !== 'CANCELLED') continue
          const clave = `${c.id}:${c.status}`
          items.push({
            clave,
            tipo: c.status === 'REQUESTED' ? 'nueva' : 'cancelada',
            paciente: c.patient?.fullName || 'Paciente',
            fecha: c.startsAt,
            vista: this.vistasNotif.has(clave),
            orden: new Date(c.startsAt).getTime(),
          })
        }
        items.sort((a, b) => (a.tipo === b.tipo ? b.orden - a.orden : a.tipo === 'nueva' ? -1 : 1))
        this.notificaciones = items.slice(0, 20)
      },
      error: () => { this.cargandoNotif = false }
    })
  }

  abrirNotif(n: { clave: string; vista: boolean }) {
    n.vista = true
    this.vistasNotif.add(n.clave)
    localStorage.setItem('ev_notif_vistas', JSON.stringify([...this.vistasNotif].slice(-200)))
    this.notifAbierta = false
    this.router.navigate(['/agenda'])
  }

  marcarTodasVistas() {
    for (const n of this.notificaciones) {
      n.vista = true
      this.vistasNotif.add(n.clave)
    }
    localStorage.setItem('ev_notif_vistas', JSON.stringify([...this.vistasNotif].slice(-200)))
  }

  // El menú móvil es un checkbox (sin JS): desmarcarlo lo cierra
  cerrarMenu() {
    const caja = document.getElementById('menu-toggle') as HTMLInputElement | null
    if (caja) caja.checked = false
  }

  cerrarSesion() {
    this.auth.cerrar()
  }
}
