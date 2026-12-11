import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { AdminSessionService } from '../services/admin-session.service';

/** Protección de navegación. La autorización real la hace el servidor en cada RPC. */
export const adminGuard: CanActivateFn = () =>
  inject(AdminSessionService).isAdmin() ? true : inject(Router).createUrlTree(['/admin/entrar']);
