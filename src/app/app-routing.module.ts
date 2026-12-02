import { NgModule } from '@angular/core';
import { ChatIaPaginaComponent } from './components/chat-ia-pagina/chat-ia-pagina.component';
import { RouterModule, Routes } from '@angular/router';
import { authGuard } from './guards/auth.guard';
import { LoginComponent } from './components/login/login.component';
import { CrearcuentaComponent } from './components/crearcuenta/crearcuenta.component';
import { LayoutComponent } from './components/layout/layout.component';
import { DashboardComponent } from './components/dashboard/dashboard.component';
import { ClientesComponent } from './components/clientes/clientes.component';
import { ExpedienteComponent } from './components/expediente/expediente.component';
import { ReunionesComponent } from './components/reuniones/reuniones.component';
import { SalaComponent } from './components/sala/sala.component';
import { AgendaComponent } from './components/agenda/agenda.component';
import { AgendaAjustesComponent } from './components/agenda-ajustes/agenda-ajustes.component';
import { PerfilComponent } from './components/perfil/perfil.component';
import { FormularioPublicoComponent } from './components/formulario-publico/formulario-publico.component';
import { FormulariosComponent } from './components/formularios/formularios.component';
import { NotasComponent } from './components/notas/notas.component';
import { BibliotecaComponent } from './components/biblioteca/biblioteca.component';
import { BibliotecaPersonalComponent } from './components/biblioteca-personal/biblioteca-personal.component';

const routes: Routes = [
  { path: '', redirectTo: 'login', pathMatch: 'full' },
  { path: 'login', component: LoginComponent },
  // Crear cuentas del equipo: solo con sesión iniciada
  { path: 'crearcuenta', component: CrearcuentaComponent, canActivate: [authGuard] },
  // La sala es pública: quien recibe el enlace entra sin iniciar sesión
  { path: 'sala/:codigo', component: SalaComponent },
  // Formulario público: quien recibe el enlace lo llena sin iniciar sesión
  { path: 'formulario/:token', component: FormularioPublicoComponent },
  {
    path: '',
    component: LayoutComponent,
    canActivate: [authGuard],
    children: [
      { path: 'dashboard', component: DashboardComponent },
      { path: 'agenda', component: AgendaComponent },
      { path: 'agenda/ajustes', component: AgendaAjustesComponent },
      { path: 'clientes', component: ClientesComponent },
      { path: 'clientes/:id', component: ExpedienteComponent },
      { path: 'notas', component: NotasComponent },
      { path: 'biblioteca', component: BibliotecaComponent },
      { path: 'biblioteca-personal', component: BibliotecaPersonalComponent },
      { path: 'formularios', component: FormulariosComponent },
      { path: 'reuniones', component: ReunionesComponent },
      { path: 'chat-ia', component: ChatIaPaginaComponent },
      { path: 'perfil', component: PerfilComponent },
      {path:'crearcuenta',component:CrearcuentaComponent}
    ],
  },
];

@NgModule({
  imports: [RouterModule.forRoot(routes)],
  exports: [RouterModule]
})
export class AppRoutingModule {}
