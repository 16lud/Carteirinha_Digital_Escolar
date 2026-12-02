
import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';

@Component({
  selector: 'app-estudante',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './estudante.html',
  styleUrl: './estudante.css'
})
export class EstudanteComponent {

  usuario = JSON.parse(localStorage.getItem('usuario') || '{}');

  constructor(private router: Router) {}

  sair() {
    localStorage.removeItem('token');
    localStorage.removeItem('usuario');
    this.router.navigate(['/login']);
  }
}
