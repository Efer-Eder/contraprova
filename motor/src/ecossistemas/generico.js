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
  { id: 'rust', nome: 'Rust', arquivo: /^Cargo\.toml$/, fontes: /[.](?:rs)$/ },
  { id: 'java', nome: 'Java ou Kotlin', arquivo: /^(?:pom\.xml|build\.gradle(?:\.kts)?)$/, fontes: /[.](?:java|kt|kts|scala)$/ },
  { id: 'dotnet', nome: '.NET', arquivo: /^.+\.(?:csproj|sln)$/, fontes: /[.](?:cs|fs|vb)$/ },
  { id: 'php', nome: 'PHP', arquivo: /^composer\.json$/, fontes: /[.](?:php)$/ },
  { id: 'ruby', nome: 'Ruby', arquivo: /^Gemfile$/, fontes: /[.](?:rb)$/ },
  { id: 'dart', nome: 'Dart ou Flutter', arquivo: /^pubspec\.yaml$/, fontes: /[.](?:dart)$/ },
  { id: 'swift', nome: 'Swift', arquivo: /^Package\.swift$/, fontes: /[.](?:swift)$/ },
  { id: 'elixir', nome: 'Elixir', arquivo: /^mix\.exs$/, fontes: /[.](?:ex|exs)$/ },
  { id: 'scala', nome: 'Scala', arquivo: /^build\.sbt$/, fontes: /[.](?:scala|sc)$/ },
  { id: 'cpp', nome: 'C ou C++', arquivo: /^(?:CMakeLists\.txt|Makefile)$/, fontes: /[.](?:c|cc|cpp|cxx|h|hh|hpp)$/ },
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

/**
 * Pastas (a raiz e até 3 níveis abaixo) com marcador de um ecossistema reconhecido só pelo nome. Serve ao
 * plano de execução por unidade: código de um desses ecossistemas não tem adaptador e nunca é aprovado em silêncio.
 * @param {string[]} arquivos Caminhos relativos do projeto.
 * @param {number} profundidadeMaxima Níveis de subpasta a procurar.
 * @returns {Array<{ caminho: string, id: string, nome: string, marcador: string, fontes: RegExp }>} Raiz primeiro, depois por caminho.
 */
export function descobrirSemAdaptador(arquivos, profundidadeMaxima = 3) {
  const achados = [];
  for (const rel of arquivos) {
    const partes = rel.split('/');
    if (partes.length - 1 > profundidadeMaxima) continue;
    const nome = partes.at(-1);
    const caminho = partes.length === 1 ? '.' : partes.slice(0, -1).join('/');
    for (const m of MARCADORES_CONHECIDOS) {
      if (m.arquivo.test(nome) && !achados.some((x) => x.caminho === caminho && x.id === m.id)) {
        achados.push({ caminho, id: m.id, nome: m.nome, marcador: nome, fontes: m.fontes });
      }
    }
  }
  return achados.sort((a, b) => (a.caminho === b.caminho ? 0 : a.caminho === '.' ? -1 : b.caminho === '.' ? 1 : a.caminho < b.caminho ? -1 : 1));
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
