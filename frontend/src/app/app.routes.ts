
import { Routes } from '@angular/router';

import { CadastroComponent } from './cadastro/cadastro';
import { AdminComponent } from './admin/admin';
import { LoginComponent } from './login/login';
import { EstudanteComponent } from './estudante/estudante';
import { MotoristaComponent } from './motorista/motorista';

export const routes: Routes = [
  { path: '', redirectTo: 'login', pathMatch: 'full' },
  { path: 'login', component: LoginComponent },
  { path: 'cadastro', component: CadastroComponent },
  { path: 'admin', component: AdminComponent },
  { path: 'estudante', component: EstudanteComponent },
  { path: 'motorista', component: MotoristaComponent }
];
