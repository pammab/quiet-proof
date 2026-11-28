# Quiet Proof para Android — como compilar e correr (Windows)

App Kotlin + Jetpack Compose (Material 3, cor de destaque verde-azulado igual à app web) com **Firebase AI Logic em modo
híbrido**: Gemini Nano no próprio telemóvel e Gemini na nuvem só quando o telemóvel não o tem. Os documentos são lidos
**só no telemóvel**.

Documentação oficial usada (funcionalidade experimental / public preview, pode mudar):
- https://firebase.google.com/docs/ai-logic/hybrid/android/get-started
- https://firebase.google.com/docs/ai-logic/hybrid/android/configuration-options
- https://developer.android.com/ai/hybrid
- https://developer.android.com/blog/posts/experimental-hybrid-inference-and-new-gemini-models-for-android

## O que a app faz
| Ecrã | O que acontece | Onde corre |
|---|---|---|
| Documents | Foto de uma fatura/recibo → texto reconhecido pelo ML Kit (modelo incluído na app) → Gemini Nano devolve JSON → o código valida (data real, total > 0, moeda; total, data e moeda têm de aparecer no texto) → 🟢/🟡 | Só no telemóvel (`InferenceMode.ONLY_ON_DEVICE`) |
| Documents | Sem Gemini Nano: mensagem clara + “Type the details” (fica *Self-reported*) | — |
| Proof | Meses cobertos, média faturada por mês, maior cliente — calculados em Kotlin (`core/ProofEngine.kt`, cêntimos inteiros). Faturas 🟡 só contam depois de confirmadas | Código |
| Proof | “Explain my proof…” → **recibo de privacidade** com o texto exato (só valores calculados, sem nomes) → Approve → `PREFER_ON_DEVICE` → emblema “On this phone” / “Cloud (approved)” lido de `response.inferenceSource` | Híbrido |
| Send | Ler o QR do Quiet Proof no computador → foto reduzida e sem metadados → cifrada (AES-GCM, chave do QR) → Firestore `relays/{id}/items` — o mesmo formato da página web do telemóvel | Código + Firestore (só dados baralhados) |

## 1. O que é preciso
- PC Windows com **Android Studio** (versão estável mais recente: https://developer.android.com/studio). Na instalação
  aceita o Android SDK e o emulador.
- Um telemóvel Android com cabo USB. Para o Gemini Nano: um modelo recente com AICore (por exemplo Pixel 9/10 ou
  Samsung Galaxy S24/S25; lista oficial: https://developer.android.com/ai/gemini-nano). **Sem** Gemini Nano a app funciona
  na mesma: os documentos ficam para escrever à mão e a explicação vai para a nuvem depois do recibo.

### Como saber se o teu telemóvel tem Gemini Nano
1. Definições → Aplicações → mostrar apps do sistema → procura **AICore** (ou “Android AICore”). Se existir, o telemóvel
   é candidato (não é garantia: alguns telemóveis têm o AICore mas não o modelo); atualiza-o na Play Store.
2. Na própria app: o cartão no topo de “Documents” diz **Private AI is ready on this phone** (pronto) ou **not available
   yet** (ainda a descarregar ou não suportado). O primeiro pedido pede ao Android para descarregar o modelo; deixa o
   telemóvel no Wi-Fi e a carregar e carrega em **Check again** mais tarde.

## 2. Registar a app no Firebase (mesmo projeto da app web)
1. Consola Firebase → ⚙️ Project settings → **Add app** → Android.
2. Package name: `com.quietproof.app`.
3. **SHA-256**: salta este campo agora (é opcional para debug). Só é preciso mais tarde para o App Check Play Integrity
   (build Release). Quando for preciso:
   no Android Studio, painel Gradle (à direita, ícone do elefante) → `app` → Tasks → android → **signingReport**
   (faz isto depois de abrir o projeto, secção 3). Copia a linha `SHA-256` da variante `debug` para a consola.
4. Descarrega **`google-services.json`** e põe-no em `android/app/` (fica fora do Git: está no `.gitignore`).
5. App Check (o Firebase passou a exigi-lo no AI Logic a 2 nov 2026): a app em **Debug** usa o *debug provider*
   (passo 4 da secção 3). Para uma build Release: App Check → Apps → Android → **Play Integrity** + SHA-256 de release.
6. Firestore (para “Send”): as regras do repositório (`firestore.rules`, bloco `relays`) têm de estar publicadas —
   `firebase deploy --only firestore:rules`, ou copiar o ficheiro para Firestore → Rules → Publish. Recomendado:
   Firestore → **TTL policies** → campo `expireAt` nos grupos `relays` e `items`.

## 3. Abrir, compilar e correr
1. Android Studio → **Open** → escolhe a pasta `android/` do repositório (não a raiz). Espera o “Gradle sync”.
   - JDK: usa o que vem com o Android Studio (File → Settings → Build, Execution, Deployment → Build Tools → Gradle →
     **Gradle JDK = jbr-21 / “Embedded JDK”**). O código compila para Java 17, que esse JDK suporta.
   - O repositório não traz os scripts `gradlew`; o Android Studio usa o ficheiro `gradle/wrapper/gradle-wrapper.properties`
     e descarrega o Gradle 8.14.3 sozinho. Se pedir para criar o wrapper ou descarregar o Gradle: aceita.
   - Se uma versão de biblioteca não for encontrada ou estiver desatualizada (sublinhado amarelo em
     `app/build.gradle.kts`): aceita a sugestão do Android Studio (Alt+Enter → *Change to …*). A biblioteca
     `firebase-ai-ondevice` está fixada à mão (ainda não está no BoM). Versões atuais: Android Studio → File → Project
     Structure → **Suggestions**, ou https://firebase.google.com/support/release-notes/android (procura “firebase-ai”).
   - Se o Studio propuser o *AGP Upgrade Assistant*, podes aceitar.
2. No telemóvel: Definições → Acerca do telefone → toca 7× em **Número de compilação** → Opções de programador →
   **Depuração USB** ligada. Liga o cabo e aceita “Permitir depuração USB”.
   - Se o telemóvel não aparecer no Android Studio (Windows): Pixel → instala o *Google USB Driver* (Settings → Android SDK →
     SDK Tools); Samsung e outras marcas → instala o driver USB do fabricante (página “OEM USB drivers” do Android:
     https://developer.android.com/studio/run/oem-usb). Também ajuda escolher “Transferência de ficheiros” na notificação USB.
3. No topo do Android Studio escolhe o telemóvel e carrega ▶︎ **Run** (variante *debug*).
4. **Token de debug do App Check**: no Logcat filtra por `DebugAppCheckProvider` e copia o token
   (`Enter this debug secret into the allow list…`). Consola Firebase → App Check → Apps → app Android → ⋮ →
   **Manage debug tokens** → Add. Sem isto o AI Logic e o Firestore recusam os pedidos. Nunca publiques o token.

## 4. O que testar (por esta ordem)
1. **Documents → Try a sample (fictional) → Invoice INV-1050**: “Bloom Studio LLC (fictional)… $2,400.00”, 🟢 Read,
   *Documented*, emblema **On this phone**. Ícone ⓘ (Privacy log): “Nothing left this phone”.
2. Foto de uma fatura impressa (fictícia) com **Take a photo**: data, total e cliente lidos. Total/data/moeda que não
   estejam no texto reconhecido → 🟡 “Check this”.
3. **Proof** com INV-1050, 1051 e 1054 (🟢): período 2026-05 a 2026-07 (3 meses), **Average invoiced per month
   $1,916.67**, maior cliente 83%.
4. **Explain my proof…** → recibo só com números → Approve → **On this phone**. Num telemóvel sem Gemini Nano (ou no
   emulador) → o recibo diz que vai para a nuvem → **Cloud (approved)**. Anota o valor de “source” que aparece no
   Privacy log (o SDK documenta `ON_DEVICE` / `IN_CLOUD`).
5. Sem Gemini Nano, **Try a sample** tem de mostrar “Private AI is not available…” e **nada** pode ir para a nuvem.
6. **Send**: no computador, Quiet Proof (sem `?mock=1`) → Add documents → “Take a photo with your phone…” → no telemóvel
   **Scan the code** → foto → **Send to my computer** → a foto aparece no computador e é lida lá.
7. Testes unitários (lógica de dinheiro, validação, prova, cifra igual à web): painel Gradle → `app` → Tasks →
   verification → **testDebugUnitTest** (ou clique direito em `app/src/test` → Run tests).

## Se algo não compilar
O SDK híbrido é *public preview* e os nomes podem mudar. Tudo o que fala com o AI Logic está em **um só ficheiro**,
`app/src/main/java/com/quietproof/app/ai/PrivateAI.kt`:
- `OnDeviceConfig(mode = InferenceMode.…)`, `@OptIn(PublicPreviewAPI::class)` — se o import não existir, usa o
  autocomplete (Ctrl+Espaço) em `com.google.firebase.ai.`.
- `response.inferenceSource` — se tiver outro nome, procura em `response.` no autocomplete; a app compara só o texto
  (`DEVICE` → no telemóvel; qualquer outra coisa conta como nuvem).
- Ícones `Icons.Filled.List` / `Send` podem aparecer riscados (obsoletos): é só um aviso.

## Ficheiros
`core/` (Kotlin puro, testado: `Models`, `Money`, `DocumentValidator`, `ProofEngine`, `RelayCrypto`) · `ai/` (`PrivateAI` — o
único com AI Logic —, `TextReader` com ML Kit, `DocumentReader`) · `data/` (`DocumentStore` no armazenamento privado da app,
cópias de segurança desligadas; `PhotoShrinker`; `PrivacyLog`; `SampleDocuments` fictícios) · `relay/RelaySender` (Firestore) ·
`ui/` (Compose: `DocumentsScreen`, `ProofScreen` com o recibo de privacidade, `SendScreen`, `Theme`) · `src/debug` e
`src/release` (`AppCheckSetup.kt`: debug provider / Play Integrity) · `src/test` (testes JUnit).
