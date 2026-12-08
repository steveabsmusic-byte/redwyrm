# Redwyrm — la locanda dei maghi

App gratuita per Magic: The Gathering. Funziona sul telefono come un'app installata e anche senza connessione.

- **Database completo offline**: tutte le carte che esistono su carta. Sono escluse le carte solo digitali e le pedine. Si aggiorna da solo ogni giorno, quindi le nuove espansioni arrivano senza fare nulla.
- **Ricerca in 7 lingue senza IA**: italiano, inglese, spagnolo, francese, tedesco, portoghese e giapponese. Cerca nomi, tipi, parole chiave e termini delle regole ("draghi", "artefatto +1 +1", "segnalini verde", "ドラゴン"). La sintassi avanzata funziona così: `t:creatura mv<=2 r:mitica`, `id:rg f:commander`, `-volare`.
- **Assistente del giocatore**: descrivi il mazzo che vuoi ("draghi rossi con pedine", "commander con Heliod") e ricevi carte suggerite, ognuna con il motivo, più combo complete o a cui manca una carta. Gratuito, offline, senza crediti.
- **Mazzi**: salvati sul dispositivo, comandante per primo, carte divise per tipo, curva di mana, terre consigliate con la formula di Frank Karsten, probabilità della mano iniziale, costo, controllo delle regole del formato (dimensione, copie, legalità, identità di colore), importazione/esportazione (Moxfield, Arena, Archidekt) e link di condivisione senza server.
- **Genera mazzo completo**: 100 carte (Commander) o 60 (altri formati) con carte vere e legali: rampa, pescata, rimozione, sinergie, pezzi di combo e terre calcolate.
- **Playtest in solitario**: mano da 7, mulligan di Londra (primo gratuito a più giocatori e in Brawl), turni, una terra per turno, tappare, zone, tassa del comandante, vita; simulazione di 1000 partite.
- **Zero costi, zero abbonamenti, zero pubblicità.**

## Come è fatta

```
scripts/build-data.mjs   ogni giorno: scarica i dati ufficiali e crea il database compatto
src/lib/search.js        motore di ricerca multilingue (offline)
src/lib/assistant.js     assistente sinergie e combo (offline)
src/lib/glossary.js      termini delle regole nelle 7 lingue
src/lib/db.js            archivio sul dispositivo (IndexedDB) e aggiornamenti
src/App.jsx, views.jsx   interfaccia
public/sw.js             service worker: avvio offline e cache delle immagini
test/                    test automatici su dati campione
.github/workflows/       aggiornamento giornaliero e pubblicazione gratuita
```

**Da dove vengono i dati**
- Carte, prezzi e immagini: export giornalieri ("bulk data") di [Scryfall](https://scryfall.com/docs/api/bulk-data).
- Combo: export completo di [Commander Spellbook](https://commanderspellbook.com), che chiede esplicitamente di usare il file unico invece della sua API.
- Dizionario multilingue: tipi e parole chiave vengono **ricavati dalle stampe ufficiali**. Per esempio, se "Creature — Dragon" è stampata in italiano "Creatura — Drago", l'app impara che drago = Dragon. Gli altri termini delle regole (segnalino, pedina, cimitero…) sono in `glossary.js`.

**Precisione**
- Il testo che fa fede è sempre quello Oracle in inglese, per regolamento. Il testo stampato nella tua lingua viene mostrato a parte, con un avviso: è la traduzione del momento in cui la carta è stata stampata.
- L'assistente non inventa nulla. Ogni consiglio nasce dal testo ufficiale delle carte o da una combo catalogata, e mostra il motivo per cui è stato scelto.

## Pubblicarla gratis (GitHub Pages)

1. Crea un repository **pubblico** su GitHub (le Actions e Pages sono gratuite per i repository pubblici) e carica questa cartella.
2. Vai in **Settings → Pages → Source** e scegli **GitHub Actions**.
3. Il flusso "Aggiorna dati e pubblica" parte da solo: esegue i test, scarica i dati, costruisce l'app e la pubblica. Poi si ripete ogni giorno.
4. Apri il link di Pages dal telefono. Su iPhone: Condividi → *Aggiungi a schermata Home*. Su Android: menu → *Installa app*.

Il primo avvio scarica il database una sola volta (decine di MB). Da lì la ricerca e l'assistente funzionano offline. Le immagini delle carte restano in memoria man mano che le guardi.

## Sviluppo

```bash
npm install
npm test          # dati campione + test su ricerca, assistente, mazzi e playtest
npm run data      # scarica i dati reali (serve internet, alcuni GB in streaming)
npm run dev       # anteprima locale
npm run build
```

## Note legali

Redwyrm is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.

L'app deve restare gratuita: lo richiedono la Fan Content Policy di Wizards e le regole d'uso di Scryfall, che vietano di mettere i suoi dati a pagamento.

## Prossime fasi

1. Account, community, mazzi pubblici e valutazioni (serve un server con account).
2. Partite tra amici e contro un bot con regole automatiche, sul motore open source XMage (licenza MIT).
