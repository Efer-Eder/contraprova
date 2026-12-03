# Publicar o Contraprova no npm

Passo a passo do mantenedor. Publicar é decisão e ação do mantenedor, com a conta dele: agente não publica pacote (veja o `AGENTS.md`). Em 2026-12-03 o pacote **não está publicado**, e o nome `contraprova` não existe no registro (`npm view contraprova` devolveu 404 nessa data; isso pode mudar até a publicação, então confira de novo).

## Estado do pacote

O `package.json` já tem `name`, `version`, `description`, `keywords`, `homepage`, `bugs`, `repository`, `license`, `author`, `engines` (Node.js 22 ou mais novo), `bin` e `files`. O pacote não tem nenhuma dependência. O `files` leva só `motor/bin`, `motor/src` e `skills`; o npm inclui sozinho o `package.json`, o `LICENSE` e os `README`. Testes, exemplos, documentação interna, workflows e `site/` ficam de fora.

A **única mudança necessária no `package.json` para publicar é remover `"private": true`**. Enquanto ele estiver lá, o `npm publish` recusa. A versão continua `0.0.1`. Se o primeiro lançamento for `0.1.0`, mude `version`, mova a seção "Não lançado" do `CHANGELOG.md` para `0.1.0 - AAAA-MM-DD` e crie a tag no mesmo PR. Isso é decisão do mantenedor e ainda não foi tomada.

O teste `motor/testes/pacote.test.js` confere a lista de arquivos de `npm pack`, instala o tarball numa pasta limpa, sem rede, e roda `--versao` e `verificar` no exemplo correto.

## Antes de publicar

1. Confirme que a `main` está verde e que você está nela, atualizada (`git switch main && git pull`).
2. Decida a versão e atualize o `CHANGELOG.md` (veja acima).
3. Rode `npm test` e `npm pack --dry-run`. Leia a lista de arquivos: ela não pode conter segredos, testes, exemplos, `.contraprova/`, nem caminho de máquina.
4. Gere o tarball (`npm pack`), instale-o numa pasta temporária (`npm install ./contraprova-<versão>.tgz`) e rode `npx contraprova --versao` e `npx contraprova verificar` num projeto de teste. Apague o tarball depois.
5. Confira o nome no registro (`npm view contraprova`) e, se quiser, em bases de marcas: a busca em bases de marcas e domínios está pendente (veja o `PROGRESS.md`).

## Conta e autenticação em duas etapas

A publicação exige 2FA na conta ou um token granular com a opção de dispensar o 2FA. Prefira a conta com 2FA: no site, em Account, Two-Factor Authentication, Enable 2FA; ou `npm profile enable-2fa auth-and-writes`, que pede o segundo fator também nas escritas, como publicar. Guarde os códigos de recuperação fora do dispositivo do segundo fator. Fonte: [Configuring two-factor authentication](https://docs.npmjs.com/configuring-two-factor-authentication), lida em 2026-12-03.

## Publicação manual

Depois de remover o `private`, na `main`, na pasta do repositório:

```sh
npm login
npm publish --access public
```

O `--access public` é exigido na primeira publicação de um pacote com escopo; para um pacote sem escopo, como este, o padrão já é público. O npm vai pedir o código do segundo fator. Anote o que ele mostrar.

## Publicação por workflow, com OIDC (opcional)

O npm aceita "trusted publishing": o workflow do GitHub Actions publica sem token guardado no repositório, e o npm gera a atestação de proveniência sozinho. O que a documentação oficial exige, lida em 2026-12-03 em [Trusted publishers](https://docs.npmjs.com/trusted-publishers):

- npm CLI 11.5.1 ou mais novo e Node.js 22.14.0 ou mais novo;
- runner hospedado pelo GitHub (self-hosted não é suportado);
- `permissions: id-token: write` (e `contents: read`) no job que roda o `npm publish`;
- na página do pacote no npm, em "Trusted Publisher", escolher GitHub Actions e informar a organização ou usuário, o repositório e o nome do arquivo do workflow (só o nome, com extensão, em `.github/workflows/`);
- `repository.url` do `package.json` tem de bater com o repositório do GitHub;
- o npm não valida a configuração ao salvar: o erro só aparece na hora de publicar. Uma configuração nova precisa de uma primeira publicação bem-sucedida em 2 dias, senão expira;
- a proveniência é gerada sozinha, só para pacote público publicado de repositório público.

Para publicar com token e `--provenance` em vez de OIDC, a documentação ([Generating provenance statements](https://docs.npmjs.com/generating-provenance-statements), lida em 2026-12-03) pede `id-token: write`, runner hospedado pelo GitHub, npm CLI 9.5.0 ou mais novo, o campo `repository` público e idêntico ao repositório, e `npm publish --provenance`. A proveniência liga o pacote ao código e ao build de origem, e não garante que o código seja livre de maldade.

Um workflow de publicação **não existe neste repositório** e não foi criado aqui: criá-lo muda a esteira e é decisão do mantenedor, num PR próprio, com as actions fixadas por SHA como nos outros workflows. Se for criado, deve rodar só em tag de versão ou por `workflow_dispatch`, com um ambiente protegido do GitHub que peça a sua aprovação antes de publicar.

## Depois de publicar

1. Em outra pasta e sem o repositório: `npx contraprova@<versão> --versao` e `verificar` num projeto de teste. Registre o resultado de verdade no `PROGRESS.md`.
2. Confira a página do pacote no npm (arquivos, README, proveniência se houver).
3. Atualize o `README.md`, o `README.en.md`, o `motor/README.md` e a página pública: hoje eles dizem que não há pacote no npm e usam `npx github:Efer-Eder/contraprova`. Troque só depois de confirmar que o pacote funciona.
4. Passos de segurança: se a conta tiver token de publicação, prefira o publicador confiável e, depois de confirmar que ele funciona, exija 2FA e proíba tokens na página do pacote.
