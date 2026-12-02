
import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './login.html',
  styleUrl: './login.css'
})
export class LoginComponent {

  email = '';
  senha = '';
  erro = '';
  carregando = false;

  constructor(
    private http: HttpClient,
    private router: Router
  ) {}

  entrar() {
    this.erro = '';

    if (!this.email || !this.senha) {
      this.erro = 'Preencha o e-mail e a senha.';
      return;
    }

    this.carregando = true;

    this.http.post<any>(
      'http://localhost:3000/auth/login',
      {
        email: this.email,
        senha: this.senha
      }
    ).subscribe({
      next: (resposta) => {
        localStorage.setItem('token', resposta.token);
        localStorage.setItem(
          'usuario',
          JSON.stringify(resposta.usuario)
        );

        this.carregando = false;

        if (resposta.usuario.perfil === 'estudante') {
          this.router.navigate(['/estudante']);
        } else if (resposta.usuario.perfil === 'motorista') {
          this.router.navigate(['/motorista']);
        }
      },
      error: (erro) => {
        this.carregando = false;
        this.erro = erro.error?.erro || 'Não foi possível realizar o login.';
      }
    });
  }
}
