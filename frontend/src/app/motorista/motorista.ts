
import { Component } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';

@Component({
  selector: 'app-motorista',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './motorista.html',
  styleUrl: './motorista.css'
})
export class MotoristaComponent {

  usuario = JSON.parse(localStorage.getItem('usuario') || '{}');

  constructor(private router: Router) {}

  sair() {
    localStorage.removeItem('token');
    localStorage.removeItem('usuario');
    this.router.navigate(['/login']);
  }
}
