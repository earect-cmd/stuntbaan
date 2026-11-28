# Opdracht: "Stuntbaan", een moderne remake van Stunts (1990)

## Doel
Bouw een 3D-racespel in de browser, geïnspireerd door het DOS-spel **Stunts / 4D Sports Driving** (1990): korte circuits vol stunts (loopings, schansen, kurkentrekkers) met echte fysica, een tegenstander en een circuit-editor. Het spel is net zo eenvoudig als het origineel, maar ziet er moderner uit.

Het spel moet **volledig offline** werken als geïnstalleerde web-app (PWA) op een **Android-telefoon (Chrome)** en in de browser op een **laptop**.

Gebruik geen originele assets of namen uit Stunts. Alles is eigen werk en wordt bij voorkeur procedureel in code opgebouwd.

## Werkwijze
- Begin in **plan mode**: stel een technisch plan en een mappenstructuur voor en wacht op mijn akkoord.
- Werk in de **fases** hieronder. Elke fase eindigt met iets wat ik kan spelen of testen. Stop na elke fase en zeg me hoe ik het kan uitproberen (lokaal en op mijn telefoon via het netwerk).
- Ik ben geen game-developer. Leg keuzes kort en in gewone taal uit.
- Gebruik git met kleine commits per onderdeel.

## Technische richtlijnen (voorstel, beargumenteer als je afwijkt)
- **Vite + TypeScript**
- **Three.js** voor de 3D-weergave
- **Rapier** (`@dimforge/rapier3d-compat`) voor de fysica, met een raycast-voertuig
- **vite-plugin-pwa** voor offline werking en installatie ("Toevoegen aan startscherm")
- Geen CDN's of externe bestanden tijdens het spelen. Alles zit in de build.
- Opslag lokaal in **IndexedDB** of localStorage, zonder server en zonder account.
- Doel: vlot **60 fps op een gemiddelde Android-telefoon**. Houd polygonen, schaduwen en draw calls beperkt en voorzie een kwaliteitsinstelling (laag/hoog).
- Het scherm staat liggend (landscape). Volledig scherm waar mogelijk.

## Stijl: low-poly modern
- Eenvoudige hoekige vormen met **zachte belichting**, schaduwen en een **pastelkleurenpalet**
- Landschap: vlak grasland met heuvels, wat bomen of rotsen als decor, water en een lucht met kleurverloop
- Een sobere, moderne interface met grote knoppen die op een telefoon makkelijk aan te tikken zijn

## Gameplay

### Rijden en fysica, zoals in het origineel
- **Echte fysica**: wie te traag in een looping rijdt, valt eraf, en een te korte sprong eindigt in het water of de kloof.
- **Crashes bestaan.** Na een crash wordt de auto na een korte pauze teruggezet op het laatst gepasseerde stuk baan, met tijdverlies.
- Wie van de baan rijdt, mag terug de baan op rijden. Valsspelen wordt tegengegaan met **checkpoints**: elk baanstuk moet in volgorde gepasseerd worden.
- Camera's: achtervolgcamera (standaard), bumpercamera en een vaste camera langs de kant. Wisselen met een knop of toets.
- Geluid: eenvoudig gesynthetiseerd motorgeluid (Web Audio) dat met het toerental meegaat, plus geluiden voor crashen en landen. Met een knop om het geluid uit te zetten.
- HUD: snelheid, rondetijd, beste tijd en positie ten opzichte van de tegenstander.

### Auto
- In de eerste versie **één auto**.
- Bouw het zo dat er later **makkelijk auto's bij kunnen**: eigenschappen zoals vermogen, topsnelheid, gewicht, grip, ophanging en model staan in een apart configuratieobject of JSON-bestand.

### Besturing (instelbaar in de instellingen)
- **Laptop**: pijltjestoetsen of WASD, spatie als handrem, C om van camera te wisselen, R om terug te zetten en Esc voor het pauzemenu.
- **Telefoon, optie A**: knoppen op het scherm, met links/rechts onderaan links en gas/rem onderaan rechts.
- **Telefoon, optie B**: sturen door de telefoon te kantelen (DeviceOrientation), met gas/rem als knoppen. Voorzie een kalibratieknop ("huidige stand = rechtdoor") en een gevoeligheidsschuif.
- Ondersteun ook een gamepad (Gamepad API) als dat weinig moeite kost.

### Tegenstanders
1. **AI-rijder**: rijdt zelfstandig op **elk** circuit, ook op zelfgebouwde. Hij volgt een ideale lijn die uit de baantegels wordt afgeleid en remt of versnelt per tegel (zo kent hij bijvoorbeeld de minimumsnelheid voor een looping en de juiste snelheid voor een schans). Er zijn **3 moeilijkheidsniveaus**. De AI gebruikt dezelfde fysica als de speler.
2. **Ghost**: een doorzichtige auto die je eigen beste rit op dat circuit naspeelt, zonder botsingen. Hij wordt per circuit lokaal bewaard en kan aan- en uitgezet worden.
- Bij het starten van een race kies je: alleen rijden, tegen de AI, tegen je ghost, of tegen allebei.

## Circuits

### Opbouw met tegels
- Een circuit is een **raster** van ongeveer 30 × 30 tegels (in het origineel was dat ook zo), plus een hoogtekaart voor het landschap.
- Bouwstenen voor de eerste versie:
  - Recht stuk, bocht (scherp en ruim), start/finish
  - **Looping**
  - **Schans met kloof of water** ertussen
  - **Kurkentrekker** (een stuk baan dat 360° om zijn as draait)
  - **Hoogteverschil**: helling op en af, verhoogde baan op pijlers, brug, en heuvels in het landschap waar de baan overheen loopt
- Elke tegel bepaalt zelf zijn geometrie, collider, de aansluitpunten (richting en hoogte) en de rijlijn voor de AI. Zo blijven nieuwe tegels later makkelijk toe te voegen.
- Een circuit wordt bewaard als **compacte JSON** met een versienummer, zodat het formaat later kan evolueren.

### Voorgemaakte circuits
- Lever **5 à 6 kant-en-klare circuits** mee, van makkelijk naar moeilijk, zodat het spel meteen speelbaar is. De editor is een extra.
- Elk circuit moet aantoonbaar uit te rijden zijn door de AI. Gebruik dat als automatische test.

### Editor
- Bovenaanzicht van het raster: tegel kiezen uit een palet, plaatsen, draaien, verwijderen en terrain ophogen of verlagen.
- Werkt met muis op de laptop en met tikken en vegen op de telefoon (pinch om te zoomen, slepen om te verschuiven).
- **Validatie**: de editor controleert of het circuit een gesloten, aansluitend parcours is met één start/finish en toont waar het misloopt.
- Knop "Testrit" om meteen te rijden, ongedaan maken/opnieuw, en circuits opslaan, hernoemen, dupliceren en verwijderen.
- Circuits blijven bewaard op het toestel waar ze gemaakt worden. Uitwisselen tussen toestellen is niet nodig.

## Menu's
- Hoofdmenu: Spelen, Editor en Instellingen
- Spelen: circuit kiezen (met een miniatuur en je beste tijd), dan de tegenstander, dan de race
- Instellingen: besturingsmethode, kantelgevoeligheid, kwaliteit, geluid aan/uit en camera
- Na de race: eindtijd, beste tijd, de vraag of de ghost bewaard moet worden, en de knoppen opnieuw/menu

## Fases
1. **Rijden**: projectopzet, auto met fysica op een testvlak, laptopbesturing en achtervolgcamera
2. **Circuit**: tegelsysteem met de basistegels (recht, bocht, start/finish), één testcircuit, checkpoints, rondetijd en HUD
3. **Stunts**: looping, schans met kloof/water, kurkentrekker, hoogteverschil en terrain, plus crashen en terugzetten
4. **Telefoon**: aanraakknoppen, kantelbesturing, instellingenmenu, prestaties op mobiel en landscape
5. **Tegenstanders**: AI-rijder met 3 niveaus en ghost-opname/afspelen
6. **Inhoud en menu's**: 5 à 6 voorgemaakte circuits, hoofdmenu, circuitkeuze, geluid en afwerking
7. **Editor**: bouwen, valideren, testrit en opslaan
8. **Offline en publicatie**: PWA (manifest, service worker, icoon), getest in vliegtuigmodus, en publicatie op **GitHub Pages**. Geef me een eenvoudige stap-voor-stapuitleg om het spel op mijn Android-telefoon te installeren.

## Klaar als
- Het spel geïnstalleerd is op mijn Android-telefoon en in **vliegtuigmodus** start en speelbaar is.
- Het op de laptop in Chrome/Edge werkt met het toetsenbord.
- Alle voorgemaakte circuits uitgereden kunnen worden, zowel door mij als door de AI.
- Ik een eigen circuit kan bouwen, testen, opslaan en er tegen de AI en mijn ghost op kan racen.
- Er een korte README is met uitleg over hoe ik het spel lokaal start, een nieuwe versie publiceer, en een auto of tegel toevoeg.
