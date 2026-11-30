# Stuntbaan

Een 3D-racespel in de browser, geïnspireerd door de stuntcircuits van begin jaren '90: korte circuits met loopings, schansen over water en kloven, kurkentrekkers en hoogteverschillen, met echte fysica, een AI-tegenstander, een ghost van je beste rit en een circuit-editor. Alles is eigen werk en wordt in code opgebouwd (geen afbeeldingen, geluidsbestanden of 3D-modellen). Het spel werkt volledig offline als geïnstalleerde app (PWA) op Android en in Chrome/Edge op de laptop.

**Speel online:** https://earect-cmd.github.io/stuntbaan/

De interface van het spel is in het Engels; deze handleiding is in het Nederlands.

---

## 1. Lokaal starten

Eenmalig: installeer [Node.js](https://nodejs.org) (LTS-versie).

```powershell
cd C:\Claude\Stunts
npm install
npm run dev
```

Open daarna **http://localhost:5173** in Chrome of Edge.

**Besturing op de laptop:** pijltjes of WASD om te rijden, spatie = handrem, C = camera wisselen, R = terug naar het laatste checkpoint, Esc = pauze, M = geluid aan/uit. Een gamepad werkt ook (A gas, B rem, X handrem, Y camera, Start pauze).

### Op je telefoon testen via het netwerk

1. Laptop en telefoon op hetzelfde wifi-netwerk.
2. `npm run dev` toont naast *Local* ook een *Network*-adres, bv. `http://192.168.1.23:5173`. Open dat adres in Chrome op je telefoon.
3. Kantelbesturing werkt alleen op een beveiligde (https) pagina. Wil je die lokaal testen, gebruik dan `npm run dev:https` en open `https://192.168.1.23:5173`. Chrome waarschuwt dan voor het certificaat: kies *Geavanceerd → Doorgaan*. In de gepubliceerde versie op GitHub Pages werkt kantelen gewoon.

---

## 2. Testen

| Commando | Wat het doet |
| --- | --- |
| `npm test` | Snelle tests: alle circuits zijn geldig, alle tegels sluiten aan, de validatie vindt fouten, de editor-logica klopt, en **de AI rijdt elk voorgemaakt circuit volledig uit** (makkelijk en moeilijk) met dezelfde fysica als de speler. Ook getest: te traag een looping in = eraf vallen. |
| `npm run e2e` | Speelt het echte spel in Edge (onzichtbaar): menu's, race tegen de AI, camera's, pauze, editor (circuit bouwen, valideren, testrit, opslaan) en de aanraakknoppen in telefoonformaat. Eerst `npm run dev` starten. Screenshots komen in `scratch/shots/`. |
| `npm run playtest` | Proefritten op alle circuits via de echte menu's, met het **toetsenbord**: een testrijder tikt de pijltjestoetsen aan zoals een mens (gas, rem, sturen, R). Elke rit met een andere auto en tegenstander; meldt tijd, crashes en beeldjes per seconde. Duurt ongeveer 15 minuten (`npm run dev` eerst). |
| `npm run editortest` | Bouwt via klikken in de editor een circuit met kombocht, tunnel, halfpipe, chicane, brug over de eigen weg en schans; schildert onverhard en ijs, kiest een landschap, test ongedaan maken, slaat op en rijdt een testrit met het toetsenbord. |
| `npm run build` en daarna `npm run preview` + `npm run test:offline` | Bouwt de app zoals hij gepubliceerd wordt en controleert dat hij **zonder netwerk** (vliegtuigmodus) start en dat je kunt racen. |

---

## 3. Publiceren op GitHub Pages

Het project bevat een workflow (`.github/workflows/deploy.yml`) die bij elke `push` naar `main` automatisch de tests draait, de app bouwt en publiceert.

**Eerste keer** (eenmalig):

```powershell
gh auth login
gh repo create stuntbaan --public --source . --push
gh api -X POST repos/{owner}/stuntbaan/pages -f build_type=workflow
```

Het spel staat daarna op **https://earect-cmd.github.io/stuntbaan/** (de eerste publicatie duurt een paar minuten; volg ze onder het tabblad *Actions* op GitHub).

**Een nieuwe versie publiceren:**

```powershell
git add -A
git commit -m "Wat er veranderd is"
git push
```

Geïnstalleerde telefoons halen de nieuwe versie automatisch op de volgende keer dat het spel met internet opstart.

---

## 4. Installeren op je Android-telefoon

1. Open op je telefoon **Chrome** en ga naar **https://earect-cmd.github.io/stuntbaan/**.
2. Wacht tot het hoofdmenu verschijnt (de eerste keer wordt alles gedownload, ca. 2 MB).
3. Tik rechtsboven op **⋮** en kies **Toevoegen aan startscherm** of **App installeren**. Bevestig met **Installeren**.
4. Het icoon *Stuntbaan* staat nu op je startscherm. Open het: het spel start schermvullend en liggend.
5. Test offline: zet **vliegtuigmodus** aan en open het spel opnieuw vanaf het startscherm. Alles werkt, ook je eigen circuits, tijden en ghosts (die blijven op je toestel bewaard).
6. Kantelen in plaats van knoppen? *Settings → Phone controls → Tilt to steer*. Houd de telefoon zoals je wilt rijden en tik op **Calibrate**. Met de schuif stel je de gevoeligheid in.

Tip: kies bij trage telefoons *Settings → Graphics → Fast (low)* (geen schaduwen, minder bomen, lagere resolutie). Op telefoons staat dit standaard al zo.

---

## 5. Een auto toevoegen

Er zijn tien auto's: **Swift GT** (allrounder), **Bolt V12** (supercar), **Kestrel** (lichte wigvorm), **Brute 4x4** (pick-up), **Sprint Hatch** (klein en wendbaar), **Furia V12** (Italiaanse wigvorm), **Endurance P1** (Le Mans-prototype), **Indy Racer** (formulewagen), **Rallye 4** (rallycoupé met vierwielaandrijving) en **Thunder ZR** (Amerikaanse muscle car). Ze zijn geïnspireerd op echte types, maar hebben eigen namen: merknamen zijn beschermd. Je kiest je auto en je tegenstander vóór de race in twee carrousels: met ◀ ▶ (of vegen op de gsm, of de pijltjestoetsen) blader je door de auto's, elk met een "foto" (het echte 3D-model, schuin van voren) en balkjes voor snelheid, acceleratie, grip en stevigheid. Die balkjes worden uit de natuurkundige getallen berekend.

Alle eigenschappen van een auto staan in **`src/game/cars.ts`**. Kopieer een blok, geef het een nieuwe `id` en `name` en pas de getallen aan:

- `power` (watt) en `maxDriveForce` (newton): hoe snel hij optrekt; `drag`: hoe hoog de topsnelheid ligt (meer = trager).
- `mass`, `grip`, `gripOffroad`, `steerMax`, `brakeForce`, `rearDrive` (0 = voorwielaandrijving, 1 = achterwiel).
- Ophanging: `suspRest`, `suspStiffness`, `suspDamping`, `suspTravel`.
- `looseGrip` (optioneel): hoeveel beter de auto grip houdt op onverhard en ijs (1 = normaal; rallyauto 1,3).
- Uiterlijk: `style` (`gt`, `super`, `wedge`, `pickup`, `hatch`, `italian`, `proto`, `openwheel`, `rally` of `muscle`), `size`, `wheelBase`, `track`, `wheelRadius`, `color`, `accent`. Het 3D-model wordt uit deze maten gebouwd (`src/render/carMesh.ts`).
- `blurb`: de zin die in het keuzescherm verschijnt.

De nieuwe auto staat daarna vanzelf in het keuzescherm. `npm test` laat elke auto elk circuit uitrijden.

### Een tegenstander toevoegen

De AI-tegenstanders staan in **`src/game/drivers.ts`**: Careful Clara (Brute 4x4), Steady Sam (Swift GT), Gravel Gabi (Rallye 4), Risky Rex (Kestrel), Full-throttle Frank (Thunder ZR), Precise Pia (Endurance P1), Wild Wanda (Bolt V12) en Ace Ayla (Indy Racer). Elk heeft een auto, een getekend portret (`face`: huidskleur, haar, bril, baard, stemming; getekend in `src/ui/portrait.ts`) en een rijstijl: `speed` (tempo), `gripUse` (hoe dicht bij de grens in bochten), `brakeA` (hoe laat remmen), `cut` (bochten afsnijden) en `wobble` (kleine stuurfoutjes).

## 6. Een tegel (baanstuk) toevoegen

Alle tegels staan in **`src/track/pieces.ts`**. Een tegel is één object met:

- `size` (aantal vakjes) en twee `connectors` (aan welke kant hij aansluit en op welke hoogte),
- `aiPath`: de rijlijn van ingang naar uitgang (de AI rijdt hierover en de checkpoints volgen hem),
- `build(vis, solid)`: de 3D-vorm. Met `sweepRoad` trek je een wegdek langs een pad; alles wat in `solid` komt, wordt ook botsbaar,
- `support`: hoe het landschap eronder reageert (`ground`, `pillars`, `dig-water`, `dig-chasm`),
- optioneel `ai: { minSpeed, maxSpeed, kicker, gap }` zodat de AI weet hoe snel hij moet zijn.

Voeg het object toe aan de lijst onderaan (`PIECES`) en aan `PALETTE_ORDER`. De editor, validatie, AI, fysica en minikaart nemen hem automatisch over. `npm test` controleert dat de rijlijn op de aansluitpunten begint en eindigt.

## 7. Voorgemaakte circuits aanpassen

`src/track/tracks/index.ts` beschrijft elk circuit als rij-instructies (`start`, `s(3)` = 3 rechte stukken, `R()` = bocht rechts, `jump('gapw')`, `add('loop')`, ...). `close()` maakt het circuit automatisch rond. Na een wijziging bewijst `npm test` dat de AI het nog kan uitrijden.

---

## 8. Hoe het in elkaar zit (in gewone taal)

- **Vite + TypeScript**: bouwt de code tot een kleine website.
- **Three.js** tekent de 3D-wereld. Het landschap, de wegen, bomen en auto's worden bij het laden uit code opgebouwd. Lage polygonen, vlakke belichting, pastelkleuren.
- **Rapier** (een physics-engine in WebAssembly) rekent zwaartekracht en botsingen uit, 120 keer per seconde.
- **De auto** is een "raycast-voertuig": één blok voor de carrosserie en vier "voelstralen" als wielen. Elke wiel-straal meet hoe ver de weg is en duwt met een veer terug; de banden geven grip binnen de grenzen van de wrijving. Omdat de stralen met de auto meedraaien, kun je ondersteboven door een looping, zolang je snel genoeg bent. (Ik heb dit zelf geschreven in plaats van Rapiers ingebouwde voertuig, om grip, crashes en de AI-tests exact in de hand te hebben.)
- **Crashes**: harde klappen tegen de carrosserie (ook tegen bomen en rotsen, die echt hard zijn), op je dak landen, in het water of de kloof vallen of achteruit uit een looping rollen. Na 1,6 seconde sta je terug op het laatst gepasseerde veilige stuk baan, met genoeg aanloop voor de volgende stunt. De klok loopt intussen door (dat is het tijdverlies).
- **Checkpoints**: elk baanstuk is een checkpoint dat je in volgorde moet passeren. Afsnijden telt dus niet; het spel zegt "Missed a checkpoint" of "Wrong way".
- **AI**: leidt uit de tegels een rijlijn en een snelheidsplan af (bochtsnelheid, remafstand, minimumsnelheid voor loopings, exacte afzetsnelheid voor schansen) en stuurt met dezelfde fysica als jij. Vier tegenstanders met elk een eigen stijl, van voorzichtig tot wild (zie hierboven).
- **Rijhulp**: in loopings en kurkentrekkers helpt het stuur je in het spoor te blijven; op de aanloop geeft het alleen een duwtje zolang je zelf niet stuurt. Het spel verplaatst de auto nooit en raakt gas en rem niet aan: te traag en je valt eraf. Uitzetten kan via *Settings → Loop assist*.
- **Ghost**: je rit wordt 20 keer per seconde opgenomen. Na de race kies je of je hem bewaart; hij rijdt dan doorzichtig mee, zonder botsingen.
- **Opslag**: circuits, beste tijden en ghosts in IndexedDB, instellingen in localStorage. Alles blijft op het toestel; geen server, geen account.
- **Offline**: een service worker (vite-plugin-pwa) bewaart alle bestanden na het eerste bezoek.

- **Kruisingen**: een verhoogde weg (*Raised road* of *Ramp on pillars*) mag in de editor over een gewone weg heen, zolang hij minstens één niveau hoger ligt. Leg de verhoogde weg dwars over de weg eronder (of een weg onder een verhoogde weg); de editor laat dan beide staan. De pijlers schuiven vanzelf opzij, en de checkpoints weten op welke van de twee wegen je rijdt. Het circuit *Figure Eight* is een voorbeeld.
- **Ondergronden**: met het penseel in de editor maak je een baanstuk van asfalt, onverhard (minder grip) of ijs (heel glad). Stunts, schansen en de start blijven asfalt. De AI past zijn bochtsnelheid en remafstand aan.
- **Nieuwe baanstukken**: kombocht (schuin, veel sneller te nemen), tunnel en halfpipe (rij tegen de wanden op als je wil).
- **Landschappen**: weide, woestijn, sneeuw en herfst (editor: *File → Landscape*), elk met eigen kleuren, lucht, bomen (dennen, cactussen, palmen, besneeuwde sparren, loofbomen) en gebouwen (schuur, boerderij, molen, silo, tankstation, watertoren, mesa's, berghutten, sneeuwmannen). Alles wat je ziet staan is hard.
- **Botsen**: auto's botsen tegen elkaar. Een tegenstander die sneller is, probeert je in te halen in plaats van je aan te rijden.
- **Chicane**: een baanstuk met twee betonblokken om en om, waar je omheen moet slalommen. Rechtdoor past niet; een blok raken is een crash.
- **Minikaart**: rechtsonder een plattegrondje met jou, de tegenstander en de ghost (op een gsm rechts in het midden, boven de knoppen).
- **Remmen in bochten**: de banden verdelen hun grip zoals ABS. Je kunt dus remmen en tegelijk sturen; gasgeven in een bocht blijft beperkt zodat je niet spint.

### Keuzes die afwijken van het originele idee

- De **kurkentrekker** draait de weg 360° en zet je één baan opzij (er is een linkse en een rechtse versie). De weg buigt altijd recht "omhoog" ten opzichte van het wegdek, zodat de auto rechtdoor kan rijden en de weg hem rond draagt; een weg die alleen om zijn as draait, kan een auto natuurkundig niet vasthouden. Draaiing en bocht bouwen over 14 m geleidelijk op en af, zoals bij een achtbaan, zodat de auto er niet uit gelanceerd wordt.
- De **looping** heeft een strakkere bovenkant dan onderkant (zoals echte achtbanen), zodat de auto niet met zijn neus de weg in slaat. Je verlaat hem een paar meter naast de ingang.
- De **ruime bocht** beslaat 2×2 vakjes; de **schans** bestaat uit drie tegels (oprit, water/kloof, landing = omgedraaide oprit), zodat je ook langere sprongen kunt bouwen.

## 9. Mappenstructuur

```
src/
  core/        constanten, random/noise
  track/       tegels (pieces.ts), raster en plaatsing, validatie + rijlijn (route.ts),
               landschap en 3D-geometrie (builder.ts), voorgemaakte circuits (tracks/)
  physics/     Rapier laden, botswereld, het raycast-voertuig
  game/        auto's, race (checkpoints, ronden, crashes), AI, ghost, race-sessie in de browser
  render/      scène, licht, lucht, landschap/baan/bomen, auto-model, camera's
  input/       toetsenbord, aanraakknoppen, kantelen, gamepad
  audio/       gesynthetiseerd geluid (Web Audio)
  editor/      circuit-editor en minikaarten
  storage/     IndexedDB en instellingen
  ui/          menu's, HUD, stijl
tests/         unit-tests en de AI-rijtest van alle circuits
scripts/       iconen genereren, browsertest (e2e), offline-test
```
