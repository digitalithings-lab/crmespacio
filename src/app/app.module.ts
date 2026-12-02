import { LOCALE_ID, NgModule } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { BrowserModule } from '@angular/platform-browser';
import { HTTP_INTERCEPTORS, HttpClientModule } from '@angular/common/http';
import { AuthInterceptor } from './interceptors/auth.interceptor';

import { AppRoutingModule } from './app-routing.module';
import { ChatIaComponent } from './components/chat-ia/chat-ia.component';
import { ChatIaPaginaComponent } from './components/chat-ia-pagina/chat-ia-pagina.component';
import { ChatIaFlotanteComponent } from './components/chat-ia-flotante/chat-ia-flotante.component';
import { AppComponent } from './app.component';
import { LoginComponent } from './components/login/login.component';
import { DashboardComponent } from './components/dashboard/dashboard.component';
import { CrearcuentaComponent } from './components/crearcuenta/crearcuenta.component';
import { LayoutComponent } from './components/layout/layout.component';
import { ClientesComponent } from './components/clientes/clientes.component';
import { NotasComponent } from './components/notas/notas.component';
import { BibliotecaComponent } from './components/biblioteca/biblioteca.component';
import { BibliotecaPersonalComponent } from './components/biblioteca-personal/biblioteca-personal.component';
import { FormsModule } from '@angular/forms';
import { ToastComponent } from './components/toast/toast.component';
import { ExpedienteComponent } from './components/expediente/expediente.component';
import { NotaFlotanteComponent } from './components/nota-flotante/nota-flotante.component';
import { ReunionesComponent } from './components/reuniones/reuniones.component';
import { AgendaComponent } from './components/agenda/agenda.component';
import { AgendaAjustesComponent } from './components/agenda-ajustes/agenda-ajustes.component';
import { RecordatoriosComponent } from './components/recordatorios/recordatorios.component';
import { FormularioPublicoComponent } from './components/formulario-publico/formulario-publico.component';
import { FormulariosComponent } from './components/formularios/formularios.component';
import { ConstructorFormularioComponent } from './components/constructor-formulario/constructor-formulario.component';
import { BuscadorClienteComponent } from './components/buscador-cliente/buscador-cliente.component';
import { FiltroClienteComponent } from './components/filtro-cliente/filtro-cliente.component';
import { SalaComponent } from './components/sala/sala.component';
import { TarjetaNotaComponent } from './components/tarjeta-nota/tarjeta-nota.component';
import { PerfilComponent } from './components/perfil/perfil.component';

registerLocaleData(localeEs)

@NgModule({
  declarations: [
    ChatIaComponent, ChatIaPaginaComponent, ChatIaFlotanteComponent,
    AppComponent,
    LoginComponent,
    DashboardComponent,
    CrearcuentaComponent,
    LayoutComponent,
    ClientesComponent,
    NotasComponent,
    BibliotecaComponent,
    BibliotecaPersonalComponent,
    ToastComponent,
    ExpedienteComponent,
    NotaFlotanteComponent,
    TarjetaNotaComponent,
    ReunionesComponent,
    SalaComponent,
    AgendaComponent,
    AgendaAjustesComponent,
    RecordatoriosComponent,
    FormularioPublicoComponent,
    FormulariosComponent,
    ConstructorFormularioComponent,
    BuscadorClienteComponent,
    FiltroClienteComponent,
    PerfilComponent,
  ],
  imports: [
    BrowserModule,
    AppRoutingModule,
    HttpClientModule,
    FormsModule


  ],
  providers: [
    { provide: LOCALE_ID, useValue: 'es' },
    { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true }
  ],
  bootstrap: [AppComponent]
})
export class AppModule { }
