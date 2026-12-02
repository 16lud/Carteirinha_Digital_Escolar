
import { HttpInterceptorFn } from '@angular/common/http';

export const authInterceptor: HttpInterceptorFn = (req, next) => {

  // Recuperar o token salvo após o login
  const token = localStorage.getItem('token');

  // Se existir token, enviar no cabeçalho da requisição
  if (token) {
    const requisicao = req.clone({
      setHeaders: {
        Authorization: `Bearer ${token}`
      }
    });

    return next(requisicao);
  }

  return next(req);
};
