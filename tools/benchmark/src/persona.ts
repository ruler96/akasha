export type RecurringPerson = { canonical: string; role: string; aliases: string[] };

export const PERSONA = {
  owner: 'Rafael Lima',
  company: 'Mapa Criativo Ltda',
  people: [
    {
      canonical: 'Rafael Lima',
      role: 'titular, dono do segundo cérebro',
      aliases: ['Rafael Lima', 'Rafael', 'Rafa'],
    },
    {
      canonical: 'Juliana Prado',
      role: 'esposa',
      aliases: ['Juliana Prado', 'JULIANA PRADO', 'Juliana', 'Ju', 'minha esposa'],
    },
    {
      canonical: 'Bruno Tavares',
      role: 'sócio da Mapa Criativo',
      aliases: ['Bruno Tavares', 'BRUNO TAVARES', 'Bruno', 'Bruninho', 'meu sócio'],
    },
    {
      canonical: 'Carla Mendes',
      role: 'advogada',
      aliases: ['Carla Mendes', 'Dra. Carla Mendes', 'Carla', 'Dra. Carla', 'a advogada'],
    },
    {
      canonical: 'Henrique Ferraz',
      role: 'psiquiatra',
      aliases: ['Henrique Ferraz', 'Dr. Henrique Ferraz', 'Dr. Henrique', 'meu psiquiatra'],
    },
    {
      canonical: 'Paula Ramos',
      role: 'psicóloga',
      aliases: ['Paula Ramos', 'Paula', 'a psicóloga'],
    },
    {
      canonical: 'Lara Prado',
      role: 'prima da Ju',
      aliases: ['Lara Prado', 'Lara'],
    },
  ] satisfies RecurringPerson[],
};
