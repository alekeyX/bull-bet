import type { Routes } from '@angular/router';
import { adminGuard } from './core/guards/admin.guard';

export const routes: Routes = [
  {
    path: '',
    title: 'Bull Bets',
    loadComponent: () => import('./features/dashboard/dashboard.page').then((m) => m.DashboardPage),
  },
  {
    path: 'apostar',
    title: 'Apostar · Bull Bets',
    loadComponent: () => import('./features/betting/betting.page').then((m) => m.BettingPage),
  },
  {
    path: 'resultados',
    title: 'Resultados · Bull Bets',
    loadComponent: () => import('./features/results/results.page').then((m) => m.ResultsPage),
  },
  {
    path: 'ranking',
    title: 'Ranking · Bull Bets',
    loadComponent: () => import('./features/leaderboard/leaderboard.page').then((m) => m.LeaderboardPage),
  },
  {
    // Registro propio con el nombre (si el organizador lo tiene abierto).
    path: 'registro',
    title: 'Registro · Bull Bets',
    loadComponent: () => import('./features/register/register.page').then((m) => m.RegisterPage),
  },
  {
    // Enlace personal: /entrar#<token>. El token viaja en el fragmento (#),
    // que el navegador nunca envía al servidor de hosting.
    path: 'entrar',
    title: 'Entrar · Bull Bets',
    loadComponent: () => import('./features/event/join.page').then((m) => m.JoinPage),
  },
  {
    path: 'admin/entrar',
    title: 'Organizador · Bull Bets',
    loadComponent: () => import('./features/admin/admin-login.page').then((m) => m.AdminLoginPage),
  },
  {
    path: 'admin',
    title: 'Panel del organizador · Bull Bets',
    canActivate: [adminGuard],
    loadComponent: () => import('./features/admin/admin.page').then((m) => m.AdminPage),
  },
  { path: '**', redirectTo: '' },
];
