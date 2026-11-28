// Adaptador genérico: usado quando nenhum adaptador especializado reconhece o projeto e há um comando
// de teste (--comando ou comandoDeTeste no contraprova.json). Executa o comando e usa o código de
// saída. Não faz inventário de testes, não conta testes, não muta (não há operadores validados para
// uma linguagem que o motor não conhece) e não procura sinais.

/**
 * Marcadores de ecossistemas que o motor reconhece só pelo nome do arquivo, sem adaptador
 * especializado. Serve apenas para dizer no relatório "reconhecido como X, sem adaptador
 * especializado: só execução genérica". Nada além do nome é inventado.
 */
export const MARCADORES_CONHECIDOS = [
  { id: 'rust', nome: 'Rust', arquivo: /^Cargo\.toml$/ },
  { id: 'java', nome: 'Java ou Kotlin', arquivo: /^(?:pom\.xml|build\.gradle(?:\.kts)?)$/ },
  { id: 'dotnet', nome: '.NET', arquivo: /^.+\.(?:csproj|sln)$/ },
  { id: 'php', nome: 'PHP', arquivo: /^composer\.json$/ },
  { id: 'ruby', nome: 'Ruby', arquivo: /^Gemfile$/ },
  { id: 'dart', nome: 'Dart ou Flutter', arquivo: /^pubspec\.yaml$/ },
  { id: 'swift', nome: 'Swift', arquivo: /^Package\.swift$/ },
  { id: 'elixir', nome: 'Elixir', arquivo: /^mix\.exs$/ },
  { id: 'scala', nome: 'Scala', arquivo: /^build\.sbt$/ },
  { id: 'cpp', nome: 'C ou C++', arquivo: /^(?:CMakeLists\.txt|Makefile)$/ },
];

/**
 * Reconhece, pelo nome de arquivos na raiz do projeto, ecossistemas que ainda não têm adaptador.
 * @param {string[]} arquivos Caminhos relativos do projeto.
 * @returns {Array<{ id: string, nome: string, marcador: string }>}
 */
export function reconhecerPeloNome(arquivos) {
  const naRaiz = arquivos.filter((a) => !a.includes('/'));
  const achados = [];
  for (const m of MARCADORES_CONHECIDOS) {
    const marcador = naRaiz.find((a) => m.arquivo.test(a));
    if (marcador) achados.push({ id: m.id, nome: m.nome, marcador });
  }
  return achados;
}

/** @type {import('./index.js').Adaptador} */
const generico = {
  id: 'generico',
  nome: 'Genérico (sem adaptador especializado)',
  extensoes: [],
  pastasIgnoradas: [],
  fichasDeTeste: () => [],
  capacidades: { inventario: false, execucao: true, prova: false, validacaoDeSintaxe: false, sinais: false, comparacao: false },
  detectar: () => null,
  comandoDeTeste: () => ({
    comando: null,
    observacao: 'Não há adaptador para este ecossistema: informe o comando de teste com --comando ou no contraprova.json.',
  }),
  ehArquivoDeTeste: () => false,
  lexico: { comentarioDeLinha: [], comentarioDeBloco: [], textosTriplos: [], textos: [] },
  analisarArquivoDeTeste: () => ({ testes: 0, ignorados: 0, assercoes: 0 }),
  mutacoes: [],
  sinaisDeCarga: [],
  sinaisDeFalhaDeAmbiente: [],
  contarTestesExecutados: () => null,
  pastasDeFonte: () => [],
};

export default generico;
