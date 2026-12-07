import { Component, Inject, PLATFORM_ID } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { Router } from '@angular/router';

@Component({
  selector: 'app-estudante',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './estudante.html',
  styleUrl: './estudante.css'
})
export class EstudanteComponent {
  usuario: any = {};

  constructor(
    private router: Router,
    @Inject(PLATFORM_ID) private platformId: Object
  ) {
    if (isPlatformBrowser(this.platformId)) {
      this.usuario = JSON.parse(localStorage.getItem('usuario') || '{}');
    }
  }

  sair() {
    if (isPlatformBrowser(this.platformId)) {
      localStorage.removeItem('token');
      localStorage.removeItem('usuario');
    }
    this.router.navigate(['/login']);
  }
}
