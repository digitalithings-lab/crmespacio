import { Component, HostListener, NgZone, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ServiceclientesService } from 'src/app/services/serviceclientes.service';
import { Senal, ServicesalaService } from 'src/app/services/servicesala.service';
import { ToastService } from 'src/app/services/toast.service';
import { AuthService } from 'src/app/services/auth.service';

interface Participante {
  id: string
  nombre: string
  stream: MediaStream
  pc: RTCPeerConnection
  conectado: boolean
  iniciador: boolean      // quien llamó primero es quien reintenta si la conexión se cae
  reconectando: boolean   // la conexión se cayó un momento: se muestra un aviso sin tapar el video
  tieneVideo: boolean     // llegan imágenes de su cámara (si no, se muestra su inicial)
  reintentando: boolean
  compartiendo: boolean   // está compartiendo su pantalla: se muestra completa, sin recortar
  camaraApagada: boolean  // apagó su cámara: se muestra su inicial en vez de un recuadro negro
  hablando: boolean       // se oye su micrófono: su recuadro se pone verde
}

type Fase = 'cargando' | 'noexiste' | 'expirada' | 'lobby' | 'llamada' | 'fin'

@Component({
  selector: 'app-sala',
  templateUrl: './sala.component.html',
  styleUrls: ['./sala.component.css']
})
export class SalaComponent implements OnInit, OnDestroy {
  public codigo = ''
  public fase: Fase = 'cargando'
  public nombre = ''
  public nombreSala = ''

  public local: MediaStream | null = null     // cámara y micrófono
  public vistaLocal: MediaStream | null = null // lo que se ve en mi recuadro (cámara o pantalla)
  public tieneVideo = false
  public tieneAudio = false
  public micActivo = true
  public camActivo = true
  public compartiendo = false
  public avisoPermisos = ''

  public participantes: Participante[] = []
  public copiado = false
  public duracionTexto = '00:00'
  public calidadRed: 'buena' | 'regular' | 'debil' = 'buena'
  public audioBloqueado = false

  // Selección de dispositivos y filtro de ruido en vivo
  public mostrarAjustes = false
  public microfonos: MediaDeviceInfo[] = []
  public camaras: MediaDeviceInfo[] = []
  public micId = ''
  public camId = ''
  public supresionRuido = true

  // Solo quien inició sesión en el panel ve el botón de notas (los invitados no)
  public esAdmin = this.auth.sesionValida
  public idexpediente: string | null = null

  private yo = this.nuevoId()
  private desde = 0
  private activo = false
  private inicioLlamada = 0
  private pantalla: MediaStream | null = null
  private pendientes = new Map<string, RTCIceCandidateInit[]>()
  private iceListo: Promise<void> = Promise.resolve()
  private wakeLock: any = null
  private relojDuracion: any = null
  private relojRed: any = null
  private prevStats = new Map<string, { lost: number; total: number }>()
  private redDebil = false
  private onDeviceChange = () => this.zone.run(() => this.cargarDispositivos())

  // Audio claro para voz: cancelación de eco, reducción de ruido, volumen automático y 48 kHz mono
  private buildAudioConstraints(): MediaTrackConstraints {
    return {
      ...(this.micId ? { deviceId: { exact: this.micId } } : {}),
      echoCancellation: true,
      noiseSuppression: this.supresionRuido,
      autoGainControl: this.supresionRuido,
      channelCount: { ideal: 1 },
      sampleRate: { ideal: 48000 }
    }
  }

  // Con STUN solo funciona en la mayoría de redes; el servidor TURN (lo pide el backend) cubre datos móviles y redes restrictivas.
  private rtcConfig: RTCConfiguration = {
    iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }]
  }

  constructor(
    private route: ActivatedRoute,
    private service: ServicesalaService,
    private clientes: ServiceclientesService,
    private toast: ToastService,
    private zone: NgZone,
    private auth: AuthService
  ) { }

  ngOnInit(): void {
    this.codigo = (this.route.snapshot.paramMap.get('codigo') ?? '').toLowerCase()
    const n = localStorage.getItem('nombre')
    const a = localStorage.getItem('apellido')
    this.nombre = [n, a].filter(Boolean).join(' ')

    // Se piden los servidores TURN mientras estás en la sala previa; si tarda más de 2.5s o falla, sigue con STUN
    this.iceListo = Promise.race([
      firstValueFrom(this.service.obtenerIce())
        .then((r) => { if (Array.isArray(r?.iceServers) && r.iceServers.length) this.rtcConfig = { iceServers: r.iceServers } })
        .catch(() => { /* se queda con STUN */ }),
      new Promise<void>(r => setTimeout(r, 2500))
    ])

    navigator.mediaDevices?.addEventListener?.('devicechange', this.onDeviceChange)

    this.service.obtenerSala(this.codigo).subscribe({
      next: (resp) => {
        this.nombreSala = resp.data?.nombre ?? ''
        this.idexpediente = resp.data?.idexpediente ?? null
        // La nota flotante deja seleccionado al cliente de esta reunión
        if (this.esAdmin && this.idexpediente) this.clientes.clienteContexto.next(this.idexpediente)
        this.fase = 'lobby'
        this.iniciarVistaPrevia()
      },
      error: (err) => { this.fase = err?.status === 410 ? 'expirada' : 'noexiste' }
    })
  }

  ngOnDestroy(): void {
    navigator.mediaDevices?.removeEventListener?.('devicechange', this.onDeviceChange)
    if (this.esAdmin) this.clientes.clienteContexto.next(null)
    this.cerrarTodo(true)
  }

  @HostListener('window:beforeunload')
  alCerrarPestana() {
    if (this.activo) this.service.avisarSalida(this.codigo, this.yo)
  }

  @HostListener('window:online')
  alVolverInternet() {
    if (!this.activo) return
    for (const p of this.participantes) {
      if (p.iniciador && p.pc.connectionState !== 'connected') this.reintentarConexion(p)
    }
  }

  @HostListener('document:visibilitychange')
  alCambiarVisibilidad() {
    if (this.activo && document.visibilityState === 'visible') this.activarWakeLock()
  }

  get enlace() {
    return `${window.location.origin}/sala/${this.codigo}`
  }

  // ================= Cámara y micrófono =================
  private async iniciarVistaPrevia() {
    const audio = this.buildAudioConstraints()
    const intentos: MediaStreamConstraints[] = [
      { video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 }, facingMode: 'user' }, audio },
      // Si la cámara no da HD, se acepta lo que tenga
      { video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 }, facingMode: 'user' }, audio },
      { video: false, audio },
      { video: false, audio: true },
      { video: true, audio: false }
    ]
    for (const c of intentos) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia(c)
        this.local = stream
        this.local.getAudioTracks().forEach(t => { try { (t as any).contentHint = 'speech' } catch { /* no disponible */ } })
        this.vistaLocal = this.soloVideo(stream)
        break
      } catch { /* prueba la siguiente combinación */ }
    }
    this.tieneVideo = !!this.local?.getVideoTracks().length
    this.tieneAudio = !!this.local?.getAudioTracks().length
    this.micActivo = this.tieneAudio
    this.camActivo = this.tieneVideo
    const audioSettings = this.local?.getAudioTracks()[0]?.getSettings?.()
    const videoSettings = this.local?.getVideoTracks()[0]?.getSettings?.()
    if (audioSettings?.deviceId) this.micId = audioSettings.deviceId
    if (videoSettings?.deviceId) this.camId = videoSettings.deviceId
    this.cargarDispositivos()
    if (!this.local) {
      this.avisoPermisos = 'No se pudo acceder a la cámara ni al micrófono. Puedes entrar igual para ver y escuchar.'
    } else if (!this.tieneVideo || !this.tieneAudio) {
      this.avisoPermisos = !this.tieneVideo ? 'Sin cámara: entrarás solo con audio.' : 'Sin micrófono: te verán pero no te oirán.'
    }
  }

  private async cargarDispositivos() {
    try {
      const lista = await navigator.mediaDevices?.enumerateDevices?.()
      if (!lista) return
      this.microfonos = lista.filter(d => d.kind === 'audioinput')
      this.camaras = lista.filter(d => d.kind === 'videoinput')
    } catch { /* sin permisos aún */ }
  }

  async cambiarMicrofono(deviceId: string) {
    this.micId = deviceId
    await this.reiniciarAudioLocal()
  }

  async alternarSupresionRuido() {
    this.supresionRuido = !this.supresionRuido
    await this.reiniciarAudioLocal()
  }

  private async reiniciarAudioLocal() {
    if (!this.tieneAudio) return
    try {
      const nuevo = await navigator.mediaDevices.getUserMedia({ audio: this.buildAudioConstraints() })
      const pista = nuevo.getAudioTracks()[0]
      if (!pista) return
      try { (pista as any).contentHint = 'speech' } catch { /* no disponible */ }
      pista.enabled = this.micActivo
      this.local?.getAudioTracks().forEach(t => { t.stop(); this.local?.removeTrack(t) })
      if (!this.local) this.local = new MediaStream()
      this.local.addTrack(pista)
      for (const p of this.participantes) {
        const sender = p.pc.getSenders().find(s => s.track?.kind === 'audio')
        try { await sender?.replaceTrack(pista) } catch { /* se ignora */ }
      }
      if (this.activo) this.medir('yo', pista)
    } catch {
      this.toast.error('No se pudo cambiar el micrófono')
    }
  }

  async cambiarCamara(deviceId: string) {
    this.camId = deviceId
    if (!this.camActivo) return
    try {
      const nuevo = await navigator.mediaDevices.getUserMedia({
        video: { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } }
      })
      const pista = nuevo.getVideoTracks()[0]
      if (!pista) return
      this.local?.getVideoTracks().forEach(t => { t.stop(); this.local?.removeTrack(t) })
      if (!this.local) this.local = new MediaStream()
      this.local.addTrack(pista)
      if (!this.compartiendo) {
        this.vistaLocal = this.soloVideo(this.local)
        await this.reemplazarVideo(pista)
        for (const p of this.participantes) this.limitarVideo(p.pc)
      }
    } catch {
      this.toast.error('No se pudo cambiar la cámara')
    }
  }

  // Copia del flujo con SOLO el video: así el recuadro propio nunca reproduce tu micrófono.
  private soloVideo(stream: MediaStream): MediaStream {
    return new MediaStream(stream.getVideoTracks())
  }

  alternarMic() {
    if (!this.tieneAudio) return
    this.micActivo = !this.micActivo
    this.local?.getAudioTracks().forEach(t => (t.enabled = this.micActivo))
  }

  // Apagar la cámara la APAGA de verdad (se suelta el dispositivo: se va la luz y el aviso del navegador),
  // y a los demás les llega un video negro mínimo mientras se les avisa para que muestren tu inicial.
  public cambiandoCamara = false
  private negro: MediaStreamTrack | null = null

  /** Video negro de relleno (320×180, 1 imagen por segundo): consume casi nada y mantiene el canal listo para volver a encender. */
  private pistaNegra(): MediaStreamTrack {
    if (this.negro && this.negro.readyState === 'live') return this.negro
    const lienzo = document.createElement('canvas')
    lienzo.width = 320; lienzo.height = 180
    const ctx = lienzo.getContext('2d')
    if (ctx) { ctx.fillStyle = '#18181b'; ctx.fillRect(0, 0, 320, 180) }
    this.negro = lienzo.captureStream(1).getVideoTracks()[0]
    return this.negro
  }

  /** Lo que se envía como video: tu pantalla, tu cámara o el relleno negro si la apagaste. */
  private videoParaEnviar(): MediaStreamTrack | null {
    if (this.compartiendo) return this.pantalla?.getVideoTracks()[0] ?? null
    if (!this.tieneVideo) return null
    return (this.camActivo && this.local?.getVideoTracks()[0]) || this.pistaNegra()
  }

  private anunciarCamara(activa: boolean) {
    for (const p of this.participantes) this.enviar('camara', p.id, { activa })
  }

  async alternarCamara() {
    if (!this.tieneVideo || this.cambiandoCamara) return
    this.cambiandoCamara = true
    try {
      if (this.camActivo) {
        // Apagar: se suelta la cámara
        this.local?.getVideoTracks().forEach(t => { t.stop(); this.local?.removeTrack(t) })
        this.camActivo = false
        this.vistaLocal = this.local ? this.soloVideo(this.local) : null
        if (!this.compartiendo) await this.reemplazarVideo(this.pistaNegra())
        this.anunciarCamara(false)
      } else {
        // Encender: se vuelve a pedir la cámara (HD, y si no da, lo que tenga)
        let pista: MediaStreamTrack | null = null
        for (const video of [{ width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 }, facingMode: 'user' } as MediaTrackConstraints, true as const]) {
          try { pista = (await navigator.mediaDevices.getUserMedia({ video })).getVideoTracks()[0]; if (pista) break } catch { /* prueba la siguiente */ }
        }
        if (!pista) { this.toast.error('No se pudo volver a encender la cámara. Revisa los permisos del navegador.'); return }
        if (!this.local) this.local = new MediaStream()
        this.local.addTrack(pista)
        this.camActivo = true
        this.vistaLocal = this.soloVideo(this.local)
        if (!this.compartiendo) {
          await this.reemplazarVideo(pista)
          for (const p of this.participantes) this.limitarVideo(p.pc)
        }
        this.anunciarCamara(true)
      }
    } finally {
      this.cambiandoCamara = false
    }
  }

  async alternarPantalla() {
    if (this.compartiendo) { this.detenerPantalla(); return }
    if (!navigator.mediaDevices?.getDisplayMedia) { this.toast.info('Tu navegador no permite compartir pantalla'); return }
    try {
      // 15 fps bastan para mostrar documentos y gastan poco ancho de banda; "exclude" evita ofrecer esta misma pestaña (haría un espejo infinito)
      const disp = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 15, max: 30 } },
        audio: false,
        selfBrowserSurface: 'exclude',
        surfaceSwitching: 'include'
      } as any)
      const track = disp.getVideoTracks()[0]
      if (!track) return
      // "detail": el navegador prioriza la nitidez del texto sobre la fluidez
      try { (track as any).contentHint = 'detail' } catch { /* no disponible */ }
      this.pantalla = disp
      this.compartiendo = true
      this.vistaLocal = new MediaStream([track])
      track.onended = () => this.zone.run(() => this.detenerPantalla())
      await this.reemplazarVideo(track)
      for (const p of this.participantes) this.limitarVideo(p.pc)
      this.anunciarPantalla(true)
    } catch { /* el usuario canceló */ }
  }

  private async detenerPantalla() {
    if (!this.compartiendo) return
    this.pantalla?.getTracks().forEach(t => { t.onended = null; t.stop() })
    this.pantalla = null
    this.compartiendo = false
    this.vistaLocal = this.local ? this.soloVideo(this.local) : null
    this.anunciarPantalla(false)
    await this.reemplazarVideo(this.videoParaEnviar())
    for (const p of this.participantes) this.limitarVideo(p.pc)
  }

  // Avisa a los demás para que muestren mi pantalla completa (sin recortar) y más grande
  private anunciarPantalla(activa: boolean) {
    for (const p of this.participantes) this.enviar('pantalla', p.id, { activa })
  }

  /** Hay alguien compartiendo pantalla (otra persona, no yo) */
  get hayPantalla(): boolean { return this.participantes.some(p => p.compartiendo) }

  private async reemplazarVideo(track: MediaStreamTrack | null) {
    for (const p of this.participantes) {
      const sender = p.pc.getTransceivers().find(t => t.receiver.track.kind === 'video')?.sender
      try { await sender?.replaceTrack(track) } catch { /* se ignora */ }
    }
  }


  // ================= Quién está hablando =================
  // Se mide el volumen de cada micrófono (el tuyo y el de los demás); si hay voz, el recuadro se pone verde.
  public yoHablando = false
  private audioCtx: AudioContext | null = null
  private medidores = new Map<string, { fuente: MediaStreamAudioSourceNode; analizador: AnalyserNode; datos: Uint8Array; ultimaVoz: number }>()
  private relojVoz: any = null
  private static readonly UMBRAL_VOZ = 0.03   // volumen mínimo (0 a 1) para considerar que hablan
  private static readonly RETENCION_MS = 450  // sigue verde un instante después de la última sílaba, para que no parpadee

  private medir(clave: string, pista?: MediaStreamTrack | null) {
    this.dejarDeMedir(clave)
    if (!pista || pista.kind !== 'audio') return
    try {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext
      if (!Ctx) return
      this.audioCtx ??= new Ctx()
      if (this.audioCtx.state === 'suspended') this.audioCtx.resume().catch(() => { /* se reanuda con el siguiente gesto */ })
      const analizador = this.audioCtx.createAnalyser()
      analizador.fftSize = 512
      analizador.smoothingTimeConstant = 0.3
      const fuente = this.audioCtx.createMediaStreamSource(new MediaStream([pista]))
      fuente.connect(analizador) // sin conectar a la salida: no se oye nada extra
      this.medidores.set(clave, { fuente, analizador, datos: new Uint8Array(analizador.fftSize), ultimaVoz: 0 })
      this.iniciarRelojVoz()
    } catch { /* sin Web Audio: simplemente no se marca quién habla */ }
  }

  private dejarDeMedir(clave: string) {
    const m = this.medidores.get(clave)
    if (!m) return
    try { m.fuente.disconnect() } catch { /* ya estaba suelto */ }
    this.medidores.delete(clave)
  }

  private iniciarRelojVoz() {
    if (this.relojVoz) return
    // Fuera de la zona de Angular: solo se actualiza la pantalla cuando alguien empieza o deja de hablar
    this.zone.runOutsideAngular(() => {
      this.relojVoz = setInterval(() => {
        const ahora = Date.now()
        const cambios: { clave: string; hablando: boolean }[] = []
        this.medidores.forEach((m, clave) => {
          m.analizador.getByteTimeDomainData(m.datos as any)
          let suma = 0
          for (let i = 0; i < m.datos.length; i++) { const v = (m.datos[i] - 128) / 128; suma += v * v }
          if (Math.sqrt(suma / m.datos.length) > SalaComponent.UMBRAL_VOZ) m.ultimaVoz = ahora
          const hablando = ahora - m.ultimaVoz < SalaComponent.RETENCION_MS
          const actual = clave === 'yo' ? this.yoHablando : !!this.buscar(clave)?.hablando
          if (hablando !== actual) cambios.push({ clave, hablando })
        })
        if (cambios.length) {
          this.zone.run(() => cambios.forEach(c => {
            if (c.clave === 'yo') this.yoHablando = c.hablando
            else { const p = this.buscar(c.clave); if (p) p.hablando = c.hablando }
          }))
        }
      }, 120)
    })
  }

  private detenerMedidores() {
    clearInterval(this.relojVoz)
    this.relojVoz = null
    this.medidores.forEach((_m, clave) => this.dejarDeMedir(clave))
    this.audioCtx?.close().catch(() => { /* ya estaba cerrado */ })
    this.audioCtx = null
    this.yoHablando = false
  }

  // ================= Unirse / salir =================
  async unirse() {
    if (!this.nombre.trim()) { this.toast.info('Escribe tu nombre para entrar'); return }
    this.mostrarAjustes = false
    this.fase = 'llamada'
    this.activo = true
    this.inicioLlamada = Date.now()
    this.duracionTexto = '00:00'
    this.iniciarRelojDuracion()
    this.iniciarMonitorRed()
    this.activarWakeLock()
    await this.iceListo
    this.medir('yo', this.local?.getAudioTracks()[0])
    try {
      const resp = await firstValueFrom(this.service.enviarSenal(this.codigo, {
        de: this.yo, tipo: 'join', payload: { nombre: this.nombre.trim() }
      }))
      this.desde = resp.data.id
      this.sondear()
    } catch {
      this.toast.error('No se pudo entrar a la reunión')
      this.cerrarTodo(false)
      this.fase = 'lobby'
      this.iniciarVistaPrevia()
    }
  }

  async salir() {
    try { await firstValueFrom(this.service.enviarSenal(this.codigo, { de: this.yo, tipo: 'leave' })) } catch { /* ya salimos */ }
    this.cerrarTodo(true)
    this.fase = 'fin'
  }

  volverAEntrar() {
    this.yo = this.nuevoId()
    this.fase = 'lobby'
    this.iniciarVistaPrevia()
  }

  private cerrarTodo(soltarMedia: boolean) {
    this.activo = false
    this.mostrarAjustes = false
    this.audioBloqueado = false
    this.calidadRed = 'buena'
    this.redDebil = false
    clearInterval(this.relojDuracion)
    this.relojDuracion = null
    clearInterval(this.relojRed)
    this.relojRed = null
    this.prevStats.clear()
    try { this.wakeLock?.release?.() } catch { /* ya liberado */ }
    this.wakeLock = null
    this.participantes.forEach(p => p.pc.close())
    this.participantes = []
    this.pendientes.clear()
    this.detenerMedidores()
    this.pantalla?.getTracks().forEach(t => t.stop())
    this.pantalla = null
    this.compartiendo = false
    if (soltarMedia) {
      this.negro?.stop()
      this.negro = null
      this.local?.getTracks().forEach(t => t.stop())
      this.local = null
      this.vistaLocal = null
    }
  }

  private async activarWakeLock() {
    try {
      if ((navigator as any).wakeLock?.request && !this.wakeLock) {
        this.wakeLock = await (navigator as any).wakeLock.request('screen')
        this.wakeLock?.addEventListener?.('release', () => { this.wakeLock = null })
      }
    } catch { /* no soportado o batería baja */ }
  }

  private iniciarRelojDuracion() {
    clearInterval(this.relojDuracion)
    this.relojDuracion = setInterval(() => {
      const seg = Math.max(0, Math.floor((Date.now() - this.inicioLlamada) / 1000))
      const m = String(Math.floor(seg / 60)).padStart(2, '0')
      const s = String(seg % 60).padStart(2, '0')
      this.duracionTexto = `${m}:${s}`
    }, 1000)
  }

  private iniciarMonitorRed() {
    clearInterval(this.relojRed)
    this.zone.runOutsideAngular(() => {
      this.relojRed = setInterval(async () => {
        if (!this.participantes.length) {
          if (this.calidadRed !== 'buena') this.zone.run(() => (this.calidadRed = 'buena'))
          return
        }
        let peor: 'buena' | 'regular' | 'debil' = 'buena'
        for (const p of this.participantes) {
          if (p.pc.connectionState !== 'connected') continue
          try {
            const stats = await p.pc.getStats()
            let lossRate = 0
            let rtt = 0
            stats.forEach((rep: any) => {
              if (rep.type === 'candidate-pair' && rep.state === 'succeeded' && typeof rep.currentRoundTripTime === 'number') {
                rtt = Math.max(rtt, rep.currentRoundTripTime)
              }
              if (rep.type === 'inbound-rtp' && rep.kind === 'audio') {
                const lost = Number(rep.packetsLost || 0)
                const total = lost + Number(rep.packetsReceived || 0)
                const prev = this.prevStats.get(p.id)
                if (prev && total > prev.total) {
                  lossRate = Math.max(lossRate, (lost - prev.lost) / (total - prev.total))
                }
                this.prevStats.set(p.id, { lost, total })
              }
            })
            if (lossRate > 0.05 || rtt > 0.45) peor = 'debil'
            else if ((lossRate > 0.015 || rtt > 0.25) && peor === 'buena') peor = 'regular'
          } catch { /* getStats no disponible */ }
        }
        const eraDebil = this.redDebil
        this.redDebil = peor === 'debil'
        if (eraDebil !== this.redDebil) {
          for (const p of this.participantes) this.limitarVideo(p.pc)
        }
        if (peor !== this.calidadRed) this.zone.run(() => (this.calidadRed = peor))
      }, 4000)
    })
  }

  desbloquearAudio() {
    this.audioBloqueado = false
    this.audioCtx?.resume().catch(() => { /* ignorado */ })
    document.querySelectorAll('video').forEach((v: HTMLVideoElement) => {
      if (!v.muted) v.play().catch(() => { /* ya sonando o sin stream */ })
    })
  }

  alReproducirRemoto(p: Participante, el: HTMLVideoElement) {
    p.tieneVideo = true
    if (el.paused) {
      el.play().catch((err) => {
        if (err?.name === 'NotAllowedError') this.audioBloqueado = true
      })
    }
  }

  // ================= Señalización (sondeo) =================
  private async sondear() {
    while (this.activo) {
      try {
        const resp = await firstValueFrom(this.service.leerSenales(this.codigo, this.yo, this.desde))
        for (const s of resp.data as Senal[]) {
          try { await this.procesar(s) } catch (e) { console.error('Señal con error', s.tipo, e) }
        }
        this.desde = resp.ultimo
      } catch { /* sin red un momento: se reintenta */ }
      const conectando = Date.now() - this.inicioLlamada < 15000 || this.participantes.some(p => !p.conectado)
      await new Promise(r => setTimeout(r, conectando ? 400 : 1000))
    }
  }

  private enviar(tipo: Senal['tipo'], para: string, payload: any) {
    return firstValueFrom(this.service.enviarSenal(this.codigo, { de: this.yo, para, tipo, payload })).catch(() => null)
  }

  private async procesar(s: Senal) {
    switch (s.tipo) {
      case 'join': {
        // Quien ya estaba en la sala es quien llama a la persona que llega
        if (this.buscar(s.de)) return
        const p = this.crearPeer(s.de, s.payload?.nombre, true)
        const oferta = await p.pc.createOffer()
        await p.pc.setLocalDescription(this.preferirOpusVoz(oferta))
        await this.enviar('offer', s.de, { sdp: p.pc.localDescription, nombre: this.nombre.trim() })
        break
      }
      case 'offer': {
        const p = this.buscar(s.de) ?? this.crearPeer(s.de, s.payload?.nombre, false)
        if (s.payload?.nombre) p.nombre = s.payload.nombre
        await p.pc.setRemoteDescription(s.payload.sdp)
        await this.vaciarPendientes(p)
        const respuesta = await p.pc.createAnswer()
        await p.pc.setLocalDescription(this.preferirOpusVoz(respuesta))
        await this.enviar('answer', s.de, { sdp: p.pc.localDescription })
        break
      }
      case 'answer': {
        const p = this.buscar(s.de)
        if (!p) return
        await p.pc.setRemoteDescription(s.payload.sdp)
        await this.vaciarPendientes(p)
        break
      }
      case 'ice': {
        const p = this.buscar(s.de)
        if (!p || !s.payload) return
        if (p.pc.remoteDescription) {
          await p.pc.addIceCandidate(s.payload)
        } else {
          const cola = this.pendientes.get(s.de) ?? []
          cola.push(s.payload)
          this.pendientes.set(s.de, cola)
        }
        break
      }
      case 'leave':
        this.quitar(s.de)
        break
      case 'camara': {
        const p = this.buscar(s.de)
        if (p) p.camaraApagada = s.payload?.activa === false
        break
      }
      case 'pantalla': {
        const p = this.buscar(s.de)
        if (p) p.compartiendo = !!s.payload?.activa
        break
      }
    }
  }

  private async vaciarPendientes(p: Participante) {
    const cola = this.pendientes.get(p.id) ?? []
    this.pendientes.delete(p.id)
    for (const c of cola) { try { await p.pc.addIceCandidate(c) } catch { /* candidato viejo */ } }
  }

  // ================= Conexiones entre navegadores =================
  private buscar(id: string) {
    return this.participantes.find(p => p.id === id)
  }

  private crearPeer(id: string, nombre: string | undefined, iniciador: boolean): Participante {
    const pc = new RTCPeerConnection(this.rtcConfig)
    const stream = new MediaStream()
    const p: Participante = { id, nombre: nombre || 'Invitado', stream, pc, conectado: false, iniciador, reconectando: false, tieneVideo: false, reintentando: false, compartiendo: false, camaraApagada: false, hablando: false }
    this.participantes = [...this.participantes, p]

    // IMPORTANTE: se usa addTrack (no addTransceiver). Así, cuando llega una oferta,
    // el navegador reutiliza estos canales y nuestro audio y video SÍ se envían en la respuesta.
    const audio = this.local?.getAudioTracks()[0]
    const video = this.videoParaEnviar()
    const flujo = this.local ?? new MediaStream()
    if (audio) pc.addTrack(audio, flujo)
    if (video) pc.addTrack(video, flujo)

    // Quien ofrece deja siempre abiertos canales de audio y video, aunque no tenga cámara o micrófono
    if (iniciador) {
      if (!audio) pc.addTransceiver('audio', { direction: 'sendrecv' })
      if (!video) pc.addTransceiver('video', { direction: 'sendrecv' })
    }

    // Los eventos de la conexión no pasan por la zona de Angular: se envuelven para que la pantalla se actualice.
    pc.addEventListener('track', (e) => this.zone.run(() => {
      if (!p.stream.getTracks().includes(e.track)) {
        p.stream.addTrack(e.track)
        // Reasignar el MediaStream asegura que Safari/iOS reproduzca pistas que llegan después (ej. audio tras video)
        p.stream = new MediaStream(p.stream.getTracks())
      }
      if (e.track.kind === 'audio') this.medir(id, e.track)
      if (e.track.kind === 'video') {
        p.tieneVideo = !e.track.muted
        e.track.addEventListener('unmute', () => this.zone.run(() => (p.tieneVideo = true)))
        e.track.addEventListener('mute', () => this.zone.run(() => (p.tieneVideo = false)))
      }
    }))
    pc.addEventListener('icecandidate', (e) => {
      if (e.candidate) this.enviar('ice', id, e.candidate.toJSON())
    })
    pc.addEventListener('connectionstatechange', () => this.zone.run(() => {
      const estado = pc.connectionState
      p.conectado = estado === 'connected'
      p.reconectando = estado === 'disconnected' || estado === 'failed'

      if (estado === 'connected') {
        this.limitarVideo(pc)
        // quien llega cuando ya estoy compartiendo también debe saberlo
        if (this.compartiendo) this.enviar('pantalla', id, { activa: true })
        if (this.tieneVideo && !this.camActivo) this.enviar('camara', id, { activa: false })
      }
      if (estado === 'closed') { this.quitar(id); return }

      // En celulares la conexión se cae y vuelve: se intenta recuperar antes de sacar a la persona.
      if (p.reconectando) {
        setTimeout(() => { if (this.buscar(id) && pc.connectionState !== 'connected') this.reintentarConexion(p) }, estado === 'failed' ? 500 : 4000)
        setTimeout(() => { if (this.buscar(id) && pc.connectionState !== 'connected') this.quitar(id) }, 25000)
      }
    }))
    return p
  }

  /** Reinicia la búsqueda de ruta (ICE) y vuelve a ofrecer. Solo lo hace quien llamó primero, para no chocar. */
  private async reintentarConexion(p: Participante) {
    if (!p.iniciador || p.reintentando) return
    p.reintentando = true
    try {
      const oferta = await p.pc.createOffer({ iceRestart: true })
      await p.pc.setLocalDescription(this.preferirOpusVoz(oferta))
      await this.enviar('offer', p.id, { sdp: p.pc.localDescription, nombre: this.nombre.trim() })
    } catch { /* se intentará de nuevo si sigue caída */ }
    setTimeout(() => (p.reintentando = false), 6000)
  }

  /** Optimiza Opus en el SDP para voz: activa FEC (recupera paquetes perdidos), evita cortes por DTX y estabiliza el bitrate. */
  private preferirOpusVoz(desc: RTCSessionDescriptionInit): RTCSessionDescriptionInit {
    if (!desc.sdp) return desc
    try {
      const m = desc.sdp.match(/a=rtpmap:(\d+)\s+opus\/48000/i)
      if (!m) return desc
      const pt = m[1]
      const fmtpRe = new RegExp(`(a=fmtp:${pt}\\s+)([^\\r\\n]+)`, 'i')
      let sdp = desc.sdp
      const extras = ['useinbandfec=1', 'usedtx=0', 'maxaveragebitrate=48000']
      if (fmtpRe.test(sdp)) {
        sdp = sdp.replace(fmtpRe, (_all, prefijo, params) => {
          const actuales = params.split(';').map((x: string) => x.trim()).filter(Boolean)
          for (const e of extras) {
            const clave = e.split('=')[0]
            if (!actuales.some((a: string) => a.startsWith(`${clave}=`))) actuales.push(e)
          }
          return `${prefijo}${actuales.join(';')}`
        })
      }
      return { type: desc.type, sdp }
    } catch {
      return desc
    }
  }

  /** Prioriza siempre el audio sobre el video y limita el bitrate de video para evitar voz robótica o cortada. */
  private async limitarVideo(pc: RTCPeerConnection) {
    for (const sender of pc.getSenders()) {
      const kind = sender.track?.kind
      if (kind !== 'video' && kind !== 'audio') continue
      try {
        const parametros = sender.getParameters()
        if (!parametros.encodings?.length) parametros.encodings = [{}]
        if (kind === 'audio') {
          (parametros.encodings[0] as any).priority = 'high'
          ;(parametros.encodings[0] as any).networkPriority = 'high'
        } else {
          // Video HD/SD con tope moderado; si la red está débil, baja a 350 kbps para proteger la voz
          const otros = Math.max(1, this.participantes.length)
          parametros.encodings[0].maxBitrate = this.redDebil
            ? 350_000
            : (otros === 1 ? 1_200_000 : otros === 2 ? 900_000 : 600_000)
          ;(parametros.encodings[0] as any).priority = 'low'
        }
        await sender.setParameters(parametros)
      } catch { /* el navegador no lo permite: se deja como está */ }
    }
  }

  private quitar(id: string) {
    const p = this.buscar(id)
    if (!p) return
    p.pc.close()
    this.dejarDeMedir(id)
    this.pendientes.delete(id)
    this.participantes = this.participantes.filter(x => x.id !== id)
  }

  // ================= Presentación =================
  gridClase() {
    // Con una pantalla compartida: ella arriba, grande; las personas en una fila pequeña debajo
    if (this.hayPantalla) return 'grid-cols-3 sm:grid-cols-4 grid-rows-[minmax(0,1fr)_7rem]'
    const total = this.participantes.length + 1
    if (total <= 1) return 'auto-rows-fr grid-cols-1'
    if (total === 2) return 'auto-rows-fr grid-cols-1 md:grid-cols-2'
    if (total <= 4) return 'auto-rows-fr grid-cols-1 sm:grid-cols-2'
    return 'auto-rows-fr grid-cols-2 lg:grid-cols-3'
  }

  async copiar() {
    try {
      await navigator.clipboard.writeText(this.enlace)
      this.copiado = true
      this.toast.success('Enlace copiado')
      setTimeout(() => (this.copiado = false), 2500)
    } catch {
      this.toast.error('No se pudo copiar el enlace')
    }
  }

  iniciales(nombre: string) {
    return nombre.split(' ').filter(Boolean).slice(0, 2).map(x => x[0]).join('').toUpperCase()
  }

  private nuevoId() {
    return (crypto as any).randomUUID ? crypto.randomUUID() : `p-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  }
}
