import type { Metadata } from 'next';
import TmaClient from './TmaClient';

export const metadata: Metadata = {
  title: 'The Real Skirmish — Telegram',
};

export default function TmaPage() {
  return <TmaClient />;
}
