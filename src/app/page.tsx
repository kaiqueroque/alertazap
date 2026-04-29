import { redirect } from 'next/navigation';

export default function Home() {
  // Envia qualquer visitante não autenticado para a página de login
  redirect('/login');
}
