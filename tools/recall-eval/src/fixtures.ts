import type { FakeSource } from './types/fake-mcp.types';
import type { GoldEntry, Question } from './types/questions.types';

export const SOURCES: FakeSource[] = [
  { sourceId: 'source-mortgage', title: 'Mortgage', text: 'Marta signed the mortgage with Banco Norte in March 2025 for the apartment' },
  { sourceId: 'source-garden', title: 'Garden', text: 'The garden needs new soil and the apartment balcony needs plants' },
  { sourceId: 'source-trip', title: 'Trip', text: 'Paulo booked the flight to Lisbon and the hotel near the river' },
];

export const QUESTIONS: Question[] = [
  {
    id: 'Q1',
    category: 'fact_lookup',
    question: 'Qual banco financiou o apartamento de Marta?',
    restricted: false,
    sources: [{ repo: 'notes', path: 'house/mortgage.md' }],
  },
  {
    id: 'Q2',
    category: 'time_change',
    question: 'Onde Paulo reservou o hotel?',
    restricted: true,
    sources: [{ repo: 'notes', path: 'travel/trip.md' }],
  },
  { id: 'Q3', category: 'absent_or_trap', question: 'Quem comprou o carro?', restricted: false, sources: [] },
];

export const GOLD: GoldEntry[] = [
  { id: 'Q1', goldSourceIds: ['source-mortgage'], unmapped: [] },
  { id: 'Q2', goldSourceIds: ['source-trip'], unmapped: [] },
  { id: 'Q3', goldSourceIds: [], unmapped: [] },
];
