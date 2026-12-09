import { Component, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Subscription } from 'rxjs';
import { Archivo, Billetera, Cliente, Cobro, Formulario, Nota, Plantilla, ServiceclientesService } from 'src/app/services/serviceclientes.service';
import { formatoTamano, iconoArchivo } from 'src/app/utils/archivos';
import { ServicesalaService } from 'src/app/services/servicesala.service';
import { claseEstado, claseRecurrencia, claseTipo, RECURRENCIAS, TIPOS, detalleEstado, etiquetaEstado, etiquetaRecurrencia, etiquetaTipo, nombreGrupo } from 'src/app/utils/tipos';
import { ToastService } from 'src/app/services/toast.service';
import { BorradorFormulario, modeloDatos } from '../constructor-formulario/constructor-formulario.component';

type Pestana = 'expediente' | 'notas' | 'biblioteca' | 'reuniones' | 'billetera' | 'formularios'

const aInputLocal = (valor?: string | Date): string => {
  const d = valor ? new Date(valor) : new Date()
  if (Number.isNaN(d.getTime())) return ''
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000)
  return local.toISOString().slice(0, 16)
}

@Component({
  selector: 'app-expediente',
  templateUrl: './expediente.component.html',
  styleUrls: ['./expediente.component.css']
})
export class ExpedienteComponent implements OnInit, OnDestroy {
  public id = ''
  public cliente: Cliente | null = null
  public cargando = true
  public noEncontrado = false
  public tab: Pestana = 'expediente'

  public notas: Nota[] = []
  public cargandoNotas = true
  public archivos: Archivo[] = []
  public cargandoArchivos = true
  public subiendo = false
  public arrastrando = false

  public salas: any[] = []
  public cargandoSalas = true
  public creandoSala = false
  public nombreSala = ''

  // Formularios
  public formularios: Formulario[] = []
  public cargandoFormularios = true
  public constructorAbierto = false
  public guardandoForm = false
  public borradorInicial: BorradorFormulario = modeloDatos()
  public plantillas: Plantilla[] = []
  public plantillaElegida: string | null = null
  public asignando = false
  public diasUrl = 7
  public ocupadoForm: { [id: string]: boolean } = {}
  public respuestas: { formulario: Formulario; respuestas: any[] } | null = null
  public copiado: string | null = null

  // Billetera
  public billetera: Billetera | null = null
  public cargandoBilletera = true
  public correoConfigurado = true
  public correoFaltan: string[] = []
  public formCobro = { concepto: '', monto: '', moneda: 'USD', codigo_sala: '', cita_ref: '', fecha: aInputLocal() }
  public citasSinCobro: { id: string; startsAt: string; modality: string; status: string }[] = []
  public creandoCobro = false
  public cobroPagando: Cobro | null = null   // cobro cuyo formulario de pago está abierto
  public formPago = { metodo: '', referencia: '' }
  public ocupado: { [id: number]: boolean } = {}
  public metodos = ['Efectivo', 'Transferencia', 'Tarjeta', 'Otro']

  private sub?: Subscription

  constructor(
    private route: ActivatedRoute,
    private service: ServiceclientesService,
    private salaService: ServicesalaService,
    private toast: ToastService
  ) { }

  ngOnInit(): void {
    this.id = this.route.snapshot.paramMap.get('id') ?? ''
    // La nota flotante preselecciona a este cliente mientras estés en su expediente
    this.service.clienteContexto.next(this.id)
    this.cargarCliente()
    this.cargarNotas()
    this.cargarArchivos()
    this.cargarSalas()
    this.cargarBilletera()
    this.cargarFormularios()
    this.sub = this.service.notasActualizadas$.subscribe(() => this.cargarNotas())
  }

  ngOnDestroy(): void {
    this.service.clienteContexto.next(null)
    this.sub?.unsubscribe()
  }

  cargarCliente() {
    this.service.obtenerCliente(this.id).subscribe({
      next: (resp) => { this.cliente = resp.data; this.cargando = false },
      error: () => { this.cargando = false; this.noEncontrado = true }
    })
  }

  cargarNotas() {
    this.service.listarNotas(this.id).subscribe({
      next: (resp) => { this.notas = resp.data ?? []; this.cargandoNotas = false },
      error: () => { this.cargandoNotas = false }
    })
  }

  cargarArchivos() {
    this.service.listarArchivos(this.id).subscribe({
      next: (resp) => { this.archivos = resp.data ?? []; this.cargandoArchivos = false },
      error: () => { this.cargandoArchivos = false }
    })
  }

  cargarSalas() {
    this.salaService.listarSalas(this.id).subscribe({
      next: (resp) => { this.salas = resp.data ?? []; this.cargandoSalas = false },
      error: () => { this.cargandoSalas = false }
    })
  }

  cargarBilletera() {
    this.service.obtenerBilletera(this.id).subscribe({
      next: (resp) => {
        this.billetera = resp.data
        this.cargarCitasSinCobro()
        this.correoConfigurado = resp.correoConfigurado !== false
        this.correoFaltan = resp.correoFaltan ?? []
        this.cargandoBilletera = false
      },
      error: (err) => {
        this.cargandoBilletera = false
        this.toast.error(err.error?.message?.trim() || 'No se pudo cargar la billetera')
      }
    })
  }

  // Citas de Florece de este cliente que aún no tienen cobro: al cobrarlas, el cobro queda en su día de la agenda
  private cargarCitasSinCobro() {
    this.service.citasDeCliente(this.id).subscribe({
      next: (r) => (this.citasSinCobro = r.data ?? []),
      error: () => (this.citasSinCobro = [])
    })
  }

  textoCita(c: { startsAt: string; modality: string }) {
    const fecha = new Date(c.startsAt).toLocaleDateString('es', { day: '2-digit', month: 'long', year: 'numeric' })
    return `Sesión de terapia (${c.modality === 'IN_PERSON' ? 'presencial' : 'virtual'}) · ${fecha}`
  }

  // Elegir una cita precarga concepto, monto (virtual 40 USD, presencial 50 USD), moneda y fecha
  alElegirCita() {
    const c = this.citasSinCobro.find(x => x.id === this.formCobro.cita_ref)
    if (!c) return
    this.formCobro.codigo_sala = ''
    this.formCobro.concepto = this.textoCita(c)
    this.formCobro.monto = c.modality === 'IN_PERSON' ? '50' : '40'
    this.formCobro.moneda = 'USD'
    this.formCobro.fecha = aInputLocal(c.startsAt)
  }

  // Elegir una reunión sin cobro precarga el concepto y su fecha
  alElegirReunion() {
    const r = this.billetera?.reunionesSinCobro.find(x => x.codigo === this.formCobro.codigo_sala)
    if (r) {
      this.formCobro.cita_ref = ''
      this.formCobro.fecha = aInputLocal(r.fecha_creacion)
    }
    if (r && !this.formCobro.concepto.trim()) this.formCobro.concepto = r.nombre || 'Reunión'
  }

  crearCobro() {
    const f = this.formCobro
    const monto = Number(f.monto)
    if (!monto || monto <= 0) return this.toast.error('Escribe un monto mayor que 0')
    if (!f.concepto.trim() && !f.codigo_sala) return this.toast.error('Escribe el concepto del cobro')
    const fechaManual = f.fecha ? new Date(f.fecha) : null
    if (f.fecha && (!fechaManual || Number.isNaN(fechaManual.getTime()))) {
      return this.toast.error('La fecha del cobro no es válida')
    }
    if (this.creandoCobro) return
    this.creandoCobro = true
    const fechaServicio = fechaManual ? fechaManual.toISOString() : this.citasSinCobro.find(x => x.id === f.cita_ref)?.startsAt
    this.service.crearCobro({
      idexpediente: this.id, concepto: f.concepto.trim(), monto,
      moneda: f.moneda.trim().toUpperCase(), codigo_sala: f.codigo_sala || undefined,
      cita_ref: f.cita_ref || undefined,
      fecha_servicio: fechaServicio
    }).subscribe({
      next: () => {
        this.creandoCobro = false
        this.formCobro = { ...this.formCobro, concepto: '', monto: '', codigo_sala: '', cita_ref: '', fecha: aInputLocal() }
        this.toast.success('Cobro creado')
        this.cargarBilletera()
      },
      error: (err) => {
        this.creandoCobro = false
        this.toast.error(err.error?.message?.trim() || 'No se pudo crear el cobro')
      }
    })
  }

  abrirPago(c: Cobro) {
    this.cobroPagando = this.cobroPagando?.id === c.id ? null : c
    this.formPago = { metodo: '', referencia: '' }
  }

  confirmarPago(c: Cobro) {
    if (this.ocupado[c.id]) return
    this.ocupado[c.id] = true
    this.service.pagarCobro(c.id, this.formPago).subscribe({
      next: (resp) => {
        this.ocupado[c.id] = false
        this.cobroPagando = null
        this.avisoCorreo(resp.correo, 'Factura enviada al correo del cliente')
        this.cargarBilletera()
      },
      error: (err) => {
        this.ocupado[c.id] = false
        this.toast.error(err.error?.message?.trim() || 'No se pudo registrar el pago')
      }
    })
  }

  recordar(c: Cobro) {
    if (this.ocupado[c.id]) return
    this.ocupado[c.id] = true
    this.service.recordarCobro(c.id).subscribe({
      next: () => { this.ocupado[c.id] = false; this.toast.success('Recordatorio enviado al correo del cliente'); this.cargarBilletera() },
      error: (err) => { this.ocupado[c.id] = false; this.toast.error(err.error?.message?.trim() || 'No se pudo enviar el recordatorio') }
    })
  }

  reenviar(c: Cobro) {
    if (this.ocupado[c.id]) return
    this.ocupado[c.id] = true
    this.service.reenviarFactura(c.id).subscribe({
      next: (resp) => { this.ocupado[c.id] = false; this.avisoCorreo(resp.correo, 'Factura reenviada'); this.cargarBilletera() },
      error: (err) => { this.ocupado[c.id] = false; this.toast.error(err.error?.message?.trim() || 'No se pudo reenviar la factura') }
    })
  }

  descargarPdf(c: Cobro) {
    if (this.ocupado[c.id]) return
    this.ocupado[c.id] = true
    this.service.descargarFacturaPdf(c.id).subscribe({
      next: (blob) => {
        this.ocupado[c.id] = false
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = `${c.factura_numero || `Comprobante-${c.id}`}.pdf`
        a.click()
        URL.revokeObjectURL(url)
      },
      error: () => {
        this.ocupado[c.id] = false
        this.toast.error('No se pudo generar el PDF')
      }
    })
  }

  alElegirComprobante(c: Cobro, event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    if (file.size > 4 * 1024 * 1024) return this.toast.error('El comprobante supera el límite de 4 MB')
    if (this.ocupado[c.id]) return
    this.ocupado[c.id] = true
    this.service.subirComprobante(c.id, file).subscribe({
      next: () => { this.ocupado[c.id] = false; this.toast.success('Comprobante guardado'); this.cargarBilletera() },
      error: (err) => { this.ocupado[c.id] = false; this.toast.error(err.error?.message?.trim() || 'No se pudo subir el comprobante') }
    })
  }

  eliminarCobro(c: Cobro) {
    if (!confirm(`¿Eliminar el cobro "${c.concepto}"?`)) return
    this.service.eliminarCobro(c.id).subscribe({
      next: () => { this.toast.success('Cobro eliminado'); this.cargarBilletera() },
      error: (err) => this.toast.error(err.error?.message?.trim() || 'No se pudo eliminar el cobro')
    })
  }

  private avisoCorreo(resultado: string, textoOk: string) {
    if (resultado === 'enviado') this.toast.success(textoOk)
    else if (resultado === 'sin_correo') this.toast.error('Pago registrado, pero el cliente no tiene correo')
    else if (resultado === 'no_configurado') this.toast.error('Pago registrado. El envío de correos no está configurado en el servidor')
    else this.toast.error('Pago registrado, pero no se pudo enviar el correo')
  }

  dinero(monto: number | string, moneda: string) {
    try { return new Intl.NumberFormat('es', { style: 'currency', currency: moneda }).format(Number(monto)) }
    catch { return `${Number(monto).toFixed(2)} ${moneda}` }
  }

  get pendientes(): number { return this.billetera?.cobros.filter(c => c.estado === 'pendiente').length ?? 0 }

  // ---- Formularios ----
  // En una pareja, cada persona recibe su propio formulario y su propia URL
  get esPareja(): boolean { return this.personas.length > 1 }

  cargarFormularios() {
    this.service.listarFormularios(this.id).subscribe({
      next: (resp) => { this.formularios = resp.data ?? []; this.cargandoFormularios = false },
      error: () => { this.cargandoFormularios = false }
    })
    this.service.listarPlantillas().subscribe({ next: (r) => { this.plantillas = r.data ?? [] }, error: () => { } })
  }

  abrirConstructor() {
    this.borradorInicial = modeloDatos()
    this.constructorAbierto = true
  }

  guardarFormulario(b: BorradorFormulario) {
    if (this.guardandoForm) return
    this.guardandoForm = true
    this.service.crearFormulario({ idexpediente: this.id, ...b }).subscribe({
      next: () => { this.guardandoForm = false; this.constructorAbierto = false; this.toast.success(this.esPareja ? 'Formularios creados, uno para cada persona. Ahora genera sus URL.' : 'Formulario creado. Ahora genera su URL.'); this.cargarFormularios() },
      error: (err) => { this.guardandoForm = false; this.toast.error(err.error?.message?.trim() || 'No se pudo crear el formulario') }
    })
  }

  asignarPlantilla() {
    if (!this.plantillaElegida || this.asignando) return
    this.asignando = true
    this.service.asignarPlantilla(this.plantillaElegida, { idexpediente: this.id, generarUrl: true, dias: this.diasUrl }).subscribe({
      next: () => { this.asignando = false; this.plantillaElegida = null; this.toast.success(this.esPareja ? 'Formularios asignados: cada persona tiene su propia URL.' : 'Formulario asignado. La URL está lista para enviar.'); this.cargarFormularios() },
      error: (err) => { this.asignando = false; this.toast.error(err.error?.message?.trim() || 'No se pudo asignar la plantilla') }
    })
  }

  guardarComoPlantilla(f: Formulario) {
    this.service.formularioAPlantilla(f.id).subscribe({
      next: () => { this.toast.success('Guardado como plantilla. Búscalo en el menú Formularios.'); this.cargarFormularios() },
      error: (err) => this.toast.error(err.error?.message?.trim() || 'No se pudo guardar como plantilla')
    })
  }

  generarUrl(f: Formulario) {
    if (this.ocupadoForm[f.id]) return
    this.ocupadoForm[f.id] = true
    this.service.generarUrlFormulario(f.id, this.diasUrl).subscribe({
      next: () => { this.ocupadoForm[f.id] = false; this.toast.success('URL generada'); this.cargarFormularios() },
      error: (err) => { this.ocupadoForm[f.id] = false; this.toast.error(err.error?.message?.trim() || 'No se pudo generar la URL') }
    })
  }

  async copiarUrl(f: Formulario) {
    if (!f.url) return
    try { await navigator.clipboard.writeText(f.url); this.copiado = f.id; this.toast.success('URL copiada'); setTimeout(() => { if (this.copiado === f.id) this.copiado = null }, 2500) }
    catch { this.toast.error('No se pudo copiar la URL') }
  }

  enlaceWhatsapp(f: Formulario): string {
    // Cada formulario es de una persona: se le escribe a su propio teléfono
    const tel = ((this.personas.find(p => p.idexpediente === f.idexpediente) ?? this.personas[0])?.telefono ?? '').replace(/[^\d]/g, '')
    const texto = encodeURIComponent(`Hola, por favor completa este formulario: ${f.url}`)
    return tel.length >= 7 && tel !== '' ? `https://wa.me/${tel}?text=${texto}` : `https://wa.me/?text=${texto}`
  }

  cerrarUrl(f: Formulario) {
    if (!confirm('¿Cerrar el enlace? Quien lo tenga ya no podrá abrirlo.')) return
    this.service.cerrarFormulario(f.id).subscribe({
      next: () => { this.toast.success('Enlace cerrado'); this.cargarFormularios() },
      error: (err) => this.toast.error(err.error?.message?.trim() || 'No se pudo cerrar el enlace')
    })
  }

  duplicarForm(f: Formulario) {
    this.service.duplicarFormulario(f.id).subscribe({
      next: () => { this.toast.success('Copia creada'); this.cargarFormularios() },
      error: (err) => this.toast.error(err.error?.message?.trim() || 'No se pudo duplicar')
    })
  }

  eliminarForm(f: Formulario) {
    if (!confirm(`¿Eliminar el formulario "${f.titulo}"? Las respuestas se perderán (los archivos subidos se quedan en la Biblioteca).`)) return
    this.service.eliminarFormulario(f.id).subscribe({
      next: () => { this.toast.success('Formulario eliminado'); this.cargarFormularios() },
      error: (err) => this.toast.error(err.error?.message?.trim() || 'No se pudo eliminar')
    })
  }

  verRespuestas(f: Formulario) {
    this.service.respuestasFormulario(f.id).subscribe({
      next: (resp) => { this.respuestas = resp.data; this.cargarArchivos() },
      error: (err) => this.toast.error(err.error?.message?.trim() || 'No se pudieron cargar las respuestas')
    })
  }

  valorRespuesta(v: any): string { return Array.isArray(v) ? v.join(', ') : v === null || v === undefined ? '—' : String(v) }
  etiquetaEstadoForm(e: string): string { return ({ borrador: 'Sin URL', abierto: 'Enlace activo', enviado: 'Respondido', cerrado: 'Cerrado', vencido: 'Enlace vencido' } as any)[e] ?? e }
  claseEstadoForm(e: string): string {
    return e === 'enviado' ? 'bg-emerald-100 text-emerald-800' : e === 'abierto' ? 'bg-sky-100 text-sky-800' : e === 'vencido' ? 'bg-amber-100 text-amber-800' : 'bg-zinc-100 text-zinc-600'
  }
  get formulariosPendientes(): number { return this.formularios.filter(f => f.estado === 'abierto').length }

  crearReunion() {
    if (this.creandoSala) return
    this.creandoSala = true
    this.salaService.crearSala(this.id, this.nombreSala.trim()).subscribe({
      next: () => {
        this.creandoSala = false
        this.nombreSala = ''
        this.toast.success('Reunión creada')
        this.cargarSalas()
      },
      error: (err) => {
        this.creandoSala = false
        this.toast.error(err.error?.message?.trim() || 'No se pudo crear la reunión')
      }
    })
  }

  async copiarEnlace(codigo: string) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/sala/${codigo}`)
      this.toast.success('Enlace copiado')
    } catch {
      this.toast.error('No se pudo copiar el enlace')
    }
  }

  cambiar(t: Pestana) { this.tab = t }

  nuevaNota() { this.service.abrirNota() }

  // ---- Archivos ----
  alElegir(event: Event) {
    const input = event.target as HTMLInputElement
    this.subir(Array.from(input.files ?? []))
    input.value = ''
  }

  alSoltar(event: DragEvent) {
    event.preventDefault()
    this.arrastrando = false
    this.subir(Array.from(event.dataTransfer?.files ?? []))
  }

  alArrastrar(event: DragEvent) {
    event.preventDefault()
    this.arrastrando = true
  }

  private async subir(files: File[]) {
    if (!files.length || this.subiendo) return
    this.subiendo = true
    for (const file of files) {
      if (file.size > 4 * 1024 * 1024) {
        this.toast.error(`"${file.name}" supera el límite de 4 MB`)
        continue
      }
      try {
        await new Promise<void>((ok, fail) =>
          this.service.subirArchivo(this.id, file).subscribe({ next: () => ok(), error: (e) => fail(e) })
        )
        this.toast.success(`"${file.name}" subido`)
      } catch (e: any) {
        this.toast.error(e?.error?.message?.trim() || `No se pudo subir "${file.name}"`)
      }
    }
    this.subiendo = false
    this.cargarArchivos()
  }

  // ---- Presentación ----
  claseEstado(e?: string | null) { return claseEstado(e) }
  etiquetaEstado(e?: string | null) { return etiquetaEstado(e) }
  detalleEstado(c: Cliente) { return detalleEstado(c) }
  claseTipo(tipo: string) { return claseTipo(tipo) }
  etiquetaTipo(tipo: string) { return etiquetaTipo(tipo) }
  claseRecurrencia(r?: string | null) { return claseRecurrencia(r) }
  etiquetaRecurrencia(r?: string | null) { return etiquetaRecurrencia(r) }

  iniciales(c: Cliente | null = this.cliente) {
    return c ? `${c.nombre?.[0] ?? ''}${c.apellido?.[0] ?? ''}`.toUpperCase() : ''
  }

  // Las personas del expediente: una, o las dos de la pareja
  get personas(): Cliente[] {
    const c = this.cliente
    return c ? (c.integrantes?.length ? c.integrantes : [c]) : []
  }

  nombreGrupo() { return nombreGrupo(this.personas) }

  // ---- Editar los datos de una persona y corregir el tipo de cliente ----
  public editando: string | null = null  // idexpediente de la persona que se está editando
  public formEdicion = { nombre: '', apellido: '', correo: '', cedula: '', telefono: '', edad: '' as string | number }
  public guardandoEdicion = false
  public tipos = TIPOS
  public recurrencias = RECURRENCIAS
  public cambiandoTipo = false
  public tipoNuevo = ''
  public cambiandoRecurrencia = false
  public recurrenciaNueva = ''

  editar(p: Cliente) {
    this.editando = p.idexpediente
    this.formEdicion = {
      nombre: p.nombre ?? '', apellido: p.apellido === '-' ? '' : (p.apellido ?? ''),
      correo: p.correo ?? '', cedula: p.cedula ?? '', telefono: p.telefono ?? '', edad: p.edad ?? ''
    }
  }

  guardarEdicion(p: Cliente) {
    if (this.guardandoEdicion) return
    const f = this.formEdicion
    this.guardandoEdicion = true
    this.service.editarCliente(p.idexpediente, {
      nombre: f.nombre, apellido: f.apellido, correo: f.correo, cedula: f.cedula, telefono: f.telefono,
      edad: f.edad === '' ? 0 : Number(f.edad)
    }).subscribe({
      next: () => { this.guardandoEdicion = false; this.editando = null; this.toast.success('Datos guardados'); this.cargarCliente() },
      error: (err) => { this.guardandoEdicion = false; this.toast.error(err.error?.message?.trim() || 'No se pudieron guardar los datos') }
    })
  }

  abrirCambioTipo() { this.tipoNuevo = this.cliente?.tipo ?? ''; this.cambiandoTipo = true }

  guardarTipo() {
    const c = this.cliente
    if (!c || this.guardandoEdicion) return
    if (this.tipoNuevo === c.tipo) { this.cambiandoTipo = false; return }
    this.guardandoEdicion = true
    this.service.editarCliente(c.idexpediente, { tipo: this.tipoNuevo }).subscribe({
      next: () => { this.guardandoEdicion = false; this.cambiandoTipo = false; this.toast.success('Tipo de cliente actualizado'); this.cargarCliente() },
      error: (err) => { this.guardandoEdicion = false; this.toast.error(err.error?.message?.trim() || 'No se pudo cambiar el tipo') }
    })
  }

  abrirCambioRecurrencia() { this.recurrenciaNueva = this.cliente?.recurrencia ?? ''; this.cambiandoRecurrencia = true }

  guardarRecurrencia() {
    const c = this.cliente
    if (!c || this.guardandoEdicion) return
    if ((this.recurrenciaNueva || null) === (c.recurrencia || null)) { this.cambiandoRecurrencia = false; return }
    this.guardandoEdicion = true
    this.service.editarCliente(c.idexpediente, { recurrencia: this.recurrenciaNueva || null }).subscribe({
      next: () => { this.guardandoEdicion = false; this.cambiandoRecurrencia = false; this.toast.success('Recurrencia actualizada'); this.cargarCliente() },
      error: (err) => { this.guardandoEdicion = false; this.toast.error(err.error?.message?.trim() || 'No se pudo cambiar la recurrencia') }
    })
  }


  icono(nombre: string) { return iconoArchivo(nombre) }
  tamano(bytes: number | null) { return formatoTamano(bytes) }

  // ---- Constancias / Informes PDF ----
  public modalConstancia = false
  public generandoConstancia = false
  public formConstancia = { tipo: 'asistencia', titulo: 'Constancia de Asistencia Psicológica', texto: '', fecha: '' }

  abrirConstancia() {
    const hoy = new Date().toLocaleDateString('es-PA', { day: '2-digit', month: 'long', year: 'numeric' })
    const nom = this.nombreGrupo()
    this.formConstancia = {
      tipo: 'asistencia',
      titulo: 'Constancia de Asistencia Psicológica',
      fecha: hoy,
      texto: `Por medio de la presente se hace constar que ${nom} asistió a sesión de atención psicológica el ${hoy}.\n\nSe expide la presente constancia a solicitud de la parte interesada para los fines que estime convenientes.`,
    }
    this.modalConstancia = true
  }

  cambiarTipoConstancia() {
    const nom = this.nombreGrupo()
    const hoy = this.formConstancia.fecha || new Date().toLocaleDateString('es-PA', { day: '2-digit', month: 'long', year: 'numeric' })
    if (this.formConstancia.tipo === 'informe') {
      this.formConstancia.titulo = 'Informe Psicológico Clínico'
      this.formConstancia.texto = `Por medio de la presente se deja constancia del proceso de atención psicológica brindado a ${nom}, quien acude a seguimiento clínico en este consultorio.\n\nSe expide el presente informe a solicitud de la parte interesada para los fines que estime convenientes.`
    } else {
      this.formConstancia.titulo = 'Constancia de Asistencia Psicológica'
      this.formConstancia.texto = `Por medio de la presente se hace constar que ${nom} asistió a sesión de atención psicológica el ${hoy}.\n\nSe expide la presente constancia a solicitud de la parte interesada para los fines que estime convenientes.`
    }
  }

  descargarConstanciaPdf() {
    if (this.generandoConstancia) return
    this.generandoConstancia = true
    this.service.exportarConstanciaPdf(this.id, this.formConstancia).subscribe({
      next: (blob) => {
        this.generandoConstancia = false
        this.descargarBlob(blob, `${this.formConstancia.tipo === 'informe' ? 'Informe' : 'Constancia'}-${this.nombreGrupo().replace(/\s+/g, '_')}.pdf`)
        this.modalConstancia = false
        this.toast.success('PDF descargado')
      },
      error: (err) => {
        this.generandoConstancia = false
        this.toast.error(err?.error?.message || 'No se pudo generar el PDF')
      }
    })
  }

  // ---- Descargar / Imprimir formulario en PDF ----
  public descargandoFormPdf: Record<string, boolean> = {}
  public imprimiendoFormPdf: Record<string, boolean> = {}

  descargarFormPdf(f: any) {
    if (!f?.id || this.descargandoFormPdf[f.id]) return
    this.descargandoFormPdf[f.id] = true
    this.service.descargarFormularioPdf(f.id).subscribe({
      next: (blob) => {
        this.descargandoFormPdf[f.id] = false
        const slug = String(f.titulo || 'Formulario').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40)
        this.descargarBlob(blob, `Formulario-${slug}.pdf`)
      },
      error: () => {
        this.descargandoFormPdf[f.id] = false
        this.toast.error('No se pudo generar el PDF del formulario')
      }
    })
  }

  imprimirFormPdf(f: any) {
    if (!f?.id || this.imprimiendoFormPdf[f.id]) return
    this.imprimiendoFormPdf[f.id] = true
    this.service.descargarFormularioPdf(f.id).subscribe({
      next: (blob) => {
        this.imprimiendoFormPdf[f.id] = false
        this.service.imprimirPdf(blob)
      },
      error: () => {
        this.imprimiendoFormPdf[f.id] = false
        this.toast.error('No se pudo preparar el formulario para imprimir')
      }
    })
  }

  private descargarBlob(blob: Blob, nombre: string) {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = nombre
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
