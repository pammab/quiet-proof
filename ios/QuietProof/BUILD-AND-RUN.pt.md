# Quiet Proof para iPhone — como compilar e correr

App SwiftUI (iOS 26+) com **Firebase AI Logic em modo híbrido**: o modelo da Apple no próprio iPhone (através do SDK da
Firebase) e o Gemini na nuvem só quando o iPhone não o tem. Os documentos são lidos **só no iPhone**.

Documentação oficial usada (experimental, pode mudar):
- https://firebase.google.com/docs/ai-logic/hybrid/ios/get-started
- https://firebase.google.com/docs/ai-logic/hybrid/ios/configuration-options

## O que a app faz
| Ecrã | O que acontece | Onde corre |
|---|---|---|
| Documents | Foto de uma fatura/recibo → texto reconhecido pelo Vision da Apple → o modelo no iPhone devolve JSON → o código valida (data real, total > 0, moeda, o total tem de aparecer no texto) → 🟢/🟡 | Só no iPhone (`PrivateAI.readOnDevice`, sem modelo de nuvem na sessão) |
| Documents | Sem Apple Intelligence: mensagem clara + “Type the details” (fica *Self-reported*) | — |
| Proof | Meses cobertos, média mensal, maior cliente: tudo calculado em Swift (`ProofEngine`, cêntimos inteiros) | Código |
| Proof | “Explain my proof…” → **recibo de privacidade** com o texto exato (só valores faturados calculados, sem nomes) → Approve → híbrido (iPhone primeiro, nuvem se não houver) → emblema “On this iPhone” / “Cloud (approved)” lido de `modelVersion` | Híbrido |
| Send | Ler o QR do Quiet Proof no computador → foto reduzida e sem metadados → cifrada (AES-GCM, chave do QR) → Firestore `relays/{id}/items` — o mesmo formato da página web do telemóvel | Código + Firestore (só dados baralhados) |

O modelo no iPhone **não aceita imagens** (só texto, até ~4096 tokens, só com a app em primeiro plano), por isso a app
reconhece o texto da foto com o Vision primeiro.

## 1. O que é preciso
- Um Mac com **Xcode 26** ou mais recente (App Store).
- iPhone 15 Pro Max com iOS 26.2 ✅ (precisa de Apple Intelligence **ligado**: Definições → Apple Intelligence e Siri;
  o modelo descarrega-se sozinho com Wi-Fi e carregador).
- Um Apple ID gratuito chega para correr no teu iPhone (a app expira ao fim de 7 dias; voltas a correr do Xcode).

## 2. Registar a app no Firebase (mesmo projeto da app web)
1. Consola Firebase → ⚙️ Project settings → **Add app** → iOS.
2. Bundle ID: `com.quietproof.app`. Se o Xcode disser que este ID já está ocupado, usa `com.<teunome>.quietproof` no Xcode
   **e** regista uma nova app iOS com esse ID aqui (o `GoogleService-Info.plist` é diferente para cada ID).
3. Descarrega o **`GoogleService-Info.plist`**. **Não o metas no Git** (já está no `.gitignore` desta pasta).
4. AI Logic: já está ativo no projeto (Gemini Developer API). Nada a mudar.
5. App Check → Apps → a app iOS → **App Attest** (só para builds de produção; precisa de conta paga Apple Developer).
   Com o Apple ID gratuito corre sempre a partir do Xcode no esquema **Debug** (o normal com ▶︎): a app usa então o
   **debug provider** (passo 5 da secção seguinte). Uma build Release com Apple ID gratuito não passa no App Check.
6. Firestore (para “Send”): as regras do repositório (`firestore.rules`, bloco `relays`) têm de estar publicadas —
   `firebase deploy --only firestore:rules` na pasta do repositório, ou copiar o ficheiro para Firestore → Rules → Publish.
   Opcional mas recomendado: Firestore → **TTL policies** → adicionar o campo `expireAt` nos grupos de coleções `relays`
   e `items` (apaga restos ao fim de um dia).

## 3. Criar o projeto no Xcode (5 minutos)
1. Xcode → File → New → Project → iOS → **App**. Product Name `QuietProof`, Interface **SwiftUI**, Language **Swift**,
   Testing System **XCTest**, Bundle Identifier `com.quietproof.app`. Guarda-o numa pasta **vazia e fora do repositório**,
   por exemplo `~/Developer/QuietProofXcode/` (⚠️ nunca dentro de `ios/QuietProof/`: o Xcode podia substituir a pasta com o
   nosso código).
   - No navegador de ficheiros do Xcode (à esquerda), apaga `ContentView.swift` e `QuietProofApp.swift` que o Xcode criou
     (Move to Trash).
   - No Finder, abre a pasta do repositório `ios/QuietProof/QuietProof/`, seleciona **todos** os `.swift` e arrasta-os para
     a pasta `QuietProof` no navegador do Xcode. Na janela que aparece escolhe **Copy files to destination** (nas versões
     antigas: ✅ *Copy items if needed*) e marca o target **QuietProof**.
2. Target QuietProof → General → **Minimum Deployments: iOS 26.0**. Em Build Settings (procura no campo de pesquisa):
   **Swift Language Version = Swift 5** e **Default Actor Isolation = nonisolated** (os projetos novos do Xcode 26 vêm com
   Swift 6 + MainActor por omissão, que tornam erros alguns avisos de concorrência deste código). Faz o mesmo no target de testes.
3. Arrasta `GoogleService-Info.plist` para o target QuietProof (marca “Copy items if needed”).
4. Do mesmo modo, apaga o ficheiro de teste que o Xcode gerou e arrasta `ios/QuietProof/QuietProofTests/QuietProofTests.swift`
   para a pasta `QuietProofTests` (copiar, target **QuietProofTests** apenas).
   Se mais tarde mudares código no Xcode, copia os ficheiros de volta para o repositório.
5. Target → **Info** → adiciona `Privacy - Camera Usage Description` = `Take photos of invoices and receipts, and scan the code shown on your computer.`

## 4. Firebase pelo Swift Package Manager
File → Add Package Dependencies… → `https://github.com/firebase/firebase-ios-sdk` → versão **12.13.0 ou mais recente**
(“Up to Next Major”). Escolhe os produtos para o target QuietProof:
- `FirebaseAILogic`
- `FirebaseAppCheck`
- `FirebaseFirestore`
(`FirebaseCore` vem com eles.)

Se o Xcode der erro em `import FirebaseAILogic`, experimenta `import FirebaseAI` (o nome do módulo mudou entre versões).

## 5. Correr no iPhone
1. Liga o iPhone por cabo, desbloqueia, “Confiar neste computador”. No iPhone: Definições → Privacidade e Segurança →
   **Modo de programador** → ligar (reinicia).
2. Xcode → target → Signing & Capabilities → Team = o teu Apple ID (Personal Team).
3. Escolhe o iPhone no topo do Xcode e carrega ▶︎. Na primeira vez: no iPhone, Definições → Geral → VPN e Gestão de
   Dispositivos → confiar no teu Apple ID.
4. **Token de debug do App Check**: na consola do Xcode aparece `Firebase App Check debug token: XXXX…`. Copia-o para a
   consola Firebase → App Check → Apps → app iOS → ⋮ → **Manage debug tokens** → Add. Sem isto, o AI Logic e o Firestore
   recusam os pedidos (no “Send” aparece “The server refused the photo…”). Nunca publiques este token.

## 6. O que testar (por esta ordem)
1. **Documents → Try a sample (fictional) → Invoice INV-1050**: deve aparecer “Bloom Studio LLC (fictional)… $2,400.00”,
   🟢 Read, *Documented*, emblema “On this iPhone”. O ícone ✋ (Privacy log) diz “Nothing left this iPhone”.
2. Tira uma **foto a uma fatura impressa** (fictícia): deve ler data, total e cliente. Se o total não estiver no texto
   reconhecido → 🟡 “Check this”. Corrige em “Correct the details” (passa a *Self-reported*).
3. **Proof**: com as amostras INV-1050, 1051 e 1054 (todas 🟢) → período 2026-05 a 2026-07 (3 meses, incluindo junho
   sem fatura), **Average invoiced per month $1,916.67** (5.750 ÷ 3), maior cliente 83%. São valores faturados, não
   pagamentos confirmados no banco (isso faz-se no computador). Faturas 🟡 só contam depois de “The details are correct”
   ou de corrigidas (passam a *Self-reported*).
4. **Explain my proof…** → o recibo mostra só números → Approve → emblema **On this iPhone**. Depois desliga o Apple
   Intelligence nas Definições e repete → o recibo diz que vai para a nuvem → emblema **Cloud (approved)** (confirma o
   modelo `gemini-3.1-flash-lite` no teu projeto). No log aparece o `modelVersion` real: anota-o (o SDK documenta
   `apple-foundation-models-system-language-model` no dispositivo).
5. Com o Apple Intelligence desligado, “Try a sample”: tem de aparecer a mensagem “Turn on Apple Intelligence…” e
   **nada** pode ir para a nuvem (os documentos nunca usam o modelo híbrido).
6. **Send**: no computador abre Quiet Proof (sem `?mock=1`) → Add documents → “Take a photo with your phone…” → no iPhone
   **Scan the code** (na primeira vez o iOS pede acesso à câmara: Permitir) → foto → Send → no computador a foto aparece e é lida lá. Precisa de `firestore.rules` publicado.
7. Testes unitários: Xcode → Product → **Test** (⌘U). Inclui o exemplo fixo de cifra que também é verificado pelos testes
   web (`shared/relay-vector.json`), para provar que o iPhone e o computador cifram igual.

## Se algo não compilar
O SDK híbrido de iOS é experimental e as duas páginas oficiais escrevem o modelo híbrido de forma diferente. Tudo o que
fala com o AI Logic está em **um só ficheiro**, `QuietProof/PrivateAI.swift`:
- `HybridModel(primary:secondary:)` → se não existir, usa `.hybridModel(primary: …, secondary: …)` diretamente em
  `generativeModelSession(model:)`.
- `response.rawResponse.modelVersion` → se for `String` (não opcional), o `?? ""` dá só um aviso; se o nome for outro,
  procura no autocomplete de `response.rawResponse.`.
- `FirebaseAI.SystemLanguageModel.default.availability` → se os casos tiverem outros nomes, o `default:` apanha-os.
- `AppCheckDebugProvider(app:)` / `AppAttestProvider(app:)` devolvem opcionais: é esperado.

## Ficheiros
`QuietProofApp.swift` (arranque, App Check) · `PrivateAI.swift` (o único ficheiro com AI Logic) · `TextReader.swift`
(Vision) · `DocumentReader.swift` · `DocumentValidator.swift` · `Money.swift` · `ProofEngine.swift` · `DocumentStore.swift`
(ficheiros com proteção do iOS, fora do backup iCloud) · `Relay.swift` + `PhotoShrinker.swift` (enviar para o computador) ·
`PrivacyLog.swift` · vistas: `ContentView`, `DocumentsView`, `ProofView` (+ recibo de privacidade), `SendView` (+ leitor QR),
`Components` · `SampleDocuments.swift` (dados fictícios).
