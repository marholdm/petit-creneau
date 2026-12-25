# Petit Créneau

Jeu 3D pour apprendre à se garer (Three.js, TypeScript, Vite, sans framework ni serveur). Le README décrit l'architecture, les cotes de la voiture et l'ajout d'un niveau.

## Travailler

- `npm run dev`, `npm test` (physique, niveaux et leçons, environ 10 s), `npm run build` (vérifie aussi les types).
- Ne pas lancer `build` et `build:single` en même temps : Vite pose un verrou.
- **Un push sur `main` met en ligne** https://creneau.marhold.fr (Vercel). Lancer les tests et le build avant.
- Code, commentaires, textes et messages de commit sont en français. Le jeu tutoie, phrases courtes, pas de jargon.

## Piloter le jeu dans un navigateur

- `/?test` expose `window.app`. `app.manual = true` coupe la boucle, puis `app.tick(dt)` et `app.view.render()` avancent à la main. `scripts/shots.ts` montre comment jouer une leçon toute seule.
- `/?lecon=<id>` ouvre une leçon (identifiants dans `src/game/lessons.ts`). Les guides s'en servent : ne pas renommer un identifiant sans les mettre à jour.
- Redimensionner la fenêtre efface le canvas : laisser passer une image avant une capture.

## Chargement

- L'écran de chargement (`#boot`) est entièrement dans `index.html`, styles compris, pour s'afficher avant le script. Le plugin `loader-first` de `vite.config.ts` déplace la feuille de style en fin de page pour ne pas le bloquer.
- `main.ts` attend qu'il soit peint avant de construire la ville, qui bloque la page. N'y animer que `transform` et `opacity`, sinon l'animation se fige.
- Sans JavaScript ou sans WebGL, `#boot` reste affiché avec un message et la présentation du jeu (`#about`), que la classe `js` masque sinon. C'est ce que voient les robots : la garder hors du `<noscript>`, que certains ignorent, et à jour (nombre de leçons, de niveaux, cotes).

## Référencement

- Quatre pages : le jeu (`/`) et trois guides à la racine (`faire-un-creneau.html`, etc.), servis sans `.html`. Les guides doivent rester lisibles sans JavaScript.
- Nouvelle page : la déclarer dans `vite.config.ts` (`input`) et `public/sitemap.xml`, avec sa balise canonical, et la lier depuis les autres.
- Le domaine est écrit en dur dans les pages HTML, `robots.txt` et `sitemap.xml`.
- Les consignes des guides reprennent celles des leçons, validées par les tests. Si une leçon change, mettre à jour le guide et relancer `npm run shots`.
- Icônes : modifier `public/favicon.svg`, puis `npm run icons`.
- Image de partage : quand `og.jpg` change, augmenter le `?v=` dans les pages HTML, sinon les messageries gardent l'ancienne.
