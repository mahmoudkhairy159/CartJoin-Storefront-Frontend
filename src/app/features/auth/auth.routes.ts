import { Routes } from '@angular/router';

import { AuthLayoutComponent } from '@layout/auth-layout/auth-layout.component';

/**
 * `/auth/*` — split-screen shell (`AuthLayoutComponent`) with the four forms
 * as children. No registration screen exists on purpose: the backend has no
 * customer registration endpoint (see `AuthService`).
 */
export const authRoutes: Routes = [
  {
    path: '',
    component: AuthLayoutComponent,
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'sign-in' },
      {
        path: 'sign-in',
        loadComponent: () => import('./sign-in/sign-in.component').then((m) => m.SignInComponent),
        data: { title: 'auth.titles.signIn', storefrontTemplate: 'sign_in' },
      },
      {
        path: 'forgot',
        loadComponent: () =>
          import('./forgot-password/forgot-password.component').then((m) => m.ForgotPasswordComponent),
        data: { title: 'auth.titles.forgot', storefrontTemplate: 'forgot' },
      },
      {
        path: 'verify',
        loadComponent: () => import('./verify-code/verify-code.component').then((m) => m.VerifyCodeComponent),
        data: { title: 'auth.titles.verify', storefrontTemplate: 'verify' },
      },
      {
        path: 'reset',
        loadComponent: () =>
          import('./reset-password/reset-password.component').then((m) => m.ResetPasswordComponent),
        data: { title: 'auth.titles.reset', storefrontTemplate: 'reset_password' },
      },
    ],
  },
];
