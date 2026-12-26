# Petit Créneau

Jeu web pour comprendre et répéter les manœuvres de stationnement, surtout le créneau, dans une mini-Mende.
La voiture a les cotes d'une Toyota Yaris 3 hybride. Ordinateur, tablette et téléphone.

## Lancer

Il faut Node 22.12 ou plus récent.

```bash
npm install
npm run dev          # http://localhost:5173, et l'adresse réseau pour tester sur le téléphone
npm test             # vérifie la physique, les 13 niveaux et les 9 leçons
npm run build        # site statique dans dist/
npm run build:single # une seule page HTML autonome dans dist-single/
```

Il n'y a ni serveur ni compte : `dist/` se dépose tel quel sur n'importe quel hébergement statique. La progression est gardée dans le navigateur (`localStorage`).

## Mettre en ligne

Le site est sur Vercel, relié à GitHub : chaque push sur `main` déploie https://creneau.marhold.fr. Les réglages (adresses sans `.html`, cache) sont dans `vercel.json`.

## Commandes

| | Clavier | Souris et doigts |
|---|---|---|
| Volant | `←` `→` (ou `Q` `D`, `A` `D` en QWERTY), `Maj` + flèche pour aller à fond, `C` pour le remettre droit | Tourner le volant, ou les boutons « À fond » et « Droit » |
| Avancer, reculer | `↑` `↓` (ou `Z` `S`, `W` `S` en QWERTY) : le levier suit | Levier P/R/N/D, puis la pédale verte |
| Frein | `Espace` | Pédale de frein |
| Clignotants | `1` à gauche, `2` à droite (même place en AZERTY et en QWERTY) ; la voiture de derrière laisse la place de manœuvrer | Flèches de part et d'autre du volant |
| Valider | `P` | Levier sur P |
| Vue | `V` isométrique, dessus ou conducteur (avec rétros et GPS), `T` tourner la caméra, molette pour zoomer | Glisser pour tourner, pincer pour zoomer |
| Tête, vue conducteur | `A` `E` (`Q` `E` en QWERTY), elle reste où on la laisse ; `T` pour derrière ou devant | Glisser, bouton flèche pour derrière ou devant |
| Aides au sol | `G` | Bouton en haut à droite |
| Musique | `M` | Bouton note, à l'accueil et en jeu |

À l'allure d'une manœuvre, le volant reste où on le laisse, et il peut tourner à l'arrêt. Au-delà de 7 km/h en marche avant, il revient tout seul au milieu. Pédale relâchée, la voiture s'arrête toute seule ; le réglage « Rampage » la fait avancer seule en D et en R, comme la vraie.

## D'où viennent les chiffres

[Fiche technique presse de Toyota UK, janvier 2017](https://media.toyota.co.uk/wp-content/uploads/sites/5/1485445765170110MTechSpec.pdf) (Yaris 3 restylée) :

| | Pneus 15 pouces | Pneus 16 pouces |
|---|---|---|
| Longueur, largeur, hauteur | 3,95 × 1,695 × 1,51 m | identique |
| Empattement | 2,51 m | identique |
| Porte-à-faux avant, arrière | 0,81 m, 0,63 m | identique |
| Diamètre de braquage entre trottoirs | 9,6 m | 10,0 m |
| Volant, de butée à butée | 2,65 tours | 2,98 tours |

La fiche ne dit pas quelle taille de pneus va avec l'hybride, d'où le choix dans les réglages. Les voies sont celles de la même fiche (1,47 et 1,46 m en 15 pouces ; 1,46 et 1,445 m en 16 pouces).

Contrôle : 9,6 m de braquage donnent des roues avant à 36,8° en moyenne. Le volant fait 477° de chaque côté, et 477 / 36,8 = 13,0, soit exactement la démultiplication de 13.0:1 annoncée par Toyota. Le cercle hors tout calculé retombe aussi sur les 10,2 m de la fiche.

Les places suivent les dimensions usuelles de la norme NF P91-100 (2,30 m sur 5 m en bataille, environ 2,20 m en épi à 45°), avec 10 cm de plus en largeur.

## Ce qui est simplifié

- Le modèle est cinématique : pas de glisse ni de pente. C'est fidèle à l'allure d'une manœuvre, pas au-delà.
- Les rétros ne comptent pas dans les chocs (la largeur est celle de la carrosserie).
- La forme arrondie des angles de carrosserie est une approximation, calée sur le cercle de braquage hors tout.
- La ville est inspirée de Mende : vrais noms de rues et disposition générale, mais plan simplifié et sens de circulation non respectés.

## Code

- `src/core` : géométrie, cotes, modèle de voiture, collisions, notation. Aucun affichage, testable seul.
- `src/city` : plan de la ville (`plan.ts`, en mètres) et tout ce qui en découle, trottoirs, maisons, arbres (`layout.ts`).
- `src/game` : niveaux, leçons, monitrice, démos, déroulé d'une partie.
- `src/game/life.ts` : voitures qui roulent et passants. Ils suivent des circuits (`LOOPS` et `ZEBRAS` dans `plan.ts`), restent autour du joueur et le laissent toujours manœuvrer. En leçon et en démo, la rue reste calme.
- `src/render` : Three.js. `cutaway.ts` coupe les maisons qui cachent la rue, façon maison de poupée. `cabin.ts` : caméra au volant et rétros, fixés à la voiture et calculés seulement quand ils sont dans le champ. `gps.ts` : plan de bord, tiré du vrai plan de la ville.
- `src/ui` : tableau de bord et styles.

**Ajouter un niveau** : une ligne dans `src/game/levels.ts`, puis `npm run demos`. Le script cherche une manœuvre qui passe sans rien toucher, l'enregistre dans `src/game/demos.json` (elle sert de démo et fixe l'objectif de coups), et échoue si le niveau est infaisable.

**Changer l'icône** : `public/favicon.svg`, puis `npm run icons`.

**Refaire les images des guides et l'image de partage** : `npm run shots`, après un changement du rendu ou des leçons.

**Changer le nom du jeu** : `index.html`, les trois guides (`*.html`), `public/manifest.webmanifest`, `src/app.ts` (accueil) et `package.json`.
