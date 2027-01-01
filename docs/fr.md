# Adelaide Transit

Les **prochains passages des bus, trains et tramways** en temps réel et
l’**état des lignes de train et du tramway** près de chez vous à Adélaïde
(Australie-Méridionale), dans Gladys.

Intégration non officielle : elle n’est ni affiliée à Adelaide Metro ou au
gouvernement d’Australie-Méridionale, ni approuvée par eux. Elle ne porte
aucun logo d’Adelaide Metro, et ses noms n’utilisent pas la marque (les
appareils commencent par **Adelaide –**).

Elle a été testée sur les vrais flux ouverts, jamais dans une vraie maison :
dites-nous sur le forum Gladys comment elle se comporte chez vous.

## Démarrer en 3 étapes

Aucune connaissance technique n’est nécessaire, et aucun compte : il n’y a
**rien à créer, aucune clé**.

1. **Vérifiez l’adresse de votre maison dans Gladys** : _Paramètres →
   Maisons_. La maison doit avoir une position sur la carte. L’intégration
   s’en sert pour trouver les arrêts près de chez vous. La position reste dans
   votre Gladys.
2. **Installez l’intégration** depuis le catalogue, et acceptez l’accès à la
   position de la maison. Ouvrez sa page de configuration et cliquez sur
   **Enregistrer**, sans rien remplir.
3. Ouvrez l’onglet **Découverte** de l’intégration. Les 3 arrêts les plus
   proches de chez vous y sont proposés, avec leur nom et la direction de leurs
   lignes, ex. « Adelaide – Stop D North Tce - North side (281 → Paradise) »,
   ainsi que l’appareil **Adelaide – Trains et tramway**. Cliquez sur
   **Ajouter** sur chacun de ceux que vous voulez.

C’est tout. Vous avez maintenant les **prochains passages** à chaque arrêt et
l’état des lignes de train et du tramway.

Le message en haut de la page de configuration dit quoi faire ensuite. Par
exemple : « Prêt : 3 arrêts et les lignes à ajouter. Ouvrez l’onglet
Découverte… ».

Les noms des appareils commencent par **Adelaide –**, pour les retrouver
facilement dans la liste des appareils de Gladys. Vous pouvez les renommer
librement dans Gladys.

### Afficher les passages sur le tableau de bord

1. Ouvrez le tableau de bord, puis cliquez sur **Modifier**.
2. Ajoutez un widget et choisissez **Passages à Adelaide**.
3. Choisissez l’arrêt, puis enregistrez.

Le widget **État des trains et du tramway** s’ajoute de la même façon.

Les passages suivis en temps réel sont en vert. Les horaires prévus portent un
**~** et sont en gris : « ~12 min » veut dire « prévu dans 12 minutes ».

## D’où viennent les passages

- **Bus, trains et tramways** : les prédictions temps réel du flux
  GTFS-Realtime ouvert (`gtfs.adelaidemetro.com.au`, sans clé), lues une fois
  par minute pour tous vos arrêts à la fois. Le flux est reconstruit toutes les
  60 secondes : l’intégration ne le lit pas plus souvent, et l’intervalle le
  plus court réglable est de 60 secondes.
- **Véhicules pas encore suivis** : le flux n’annonce qu’environ la prochaine demi-heure
  d’un trajet, même pour un véhicule déjà en route. Les horaires prévus de l’arrêt le
  complètent (en gris, avec un **~**). Un véhicule n’apparaît qu’une fois : dès qu’il est
  suivi, sa prévision remplace l’heure prévue. Un trajet annulé dans le flux, un arrêt
  qu’il saute et un véhicule vu passer ne sont pas affichés, ni un véhicule où
  personne ne peut monter : il termine sa course à l’arrêt, ou ne s’y arrête que
  pour la descente.
  Les cars régionaux (LinkSA, Stateliner…), que le flux n’a jamais, sont laissés de côté.
- **Une heure marquée ~ n’est pas une promesse** : le passage peut avoir été supprimé, ou
  le véhicule être passé en avance, sans que le flux l’annonce. Un véhicule en retard au
  départ de son premier arrêt quitte la liste 30 secondes après son heure prévue, et
  revient quand il est suivi.
- **Les horaires, les directions et les descriptions des arrêts** viennent de Transitous,
  un service communautaire gratuit. Chacun de vos arrêts l’interroge une fois par
  demi-heure (48 requêtes par jour) ; un arrêt très fréquenté avec un filtre de lignes
  l’interroge jusqu’à trois fois plus, pour trouver une ligne rare. Les arrêts proposés et
  ceux que vous cherchez sont demandés environ une fois par jour. Un redémarrage de
  l’intégration redemande.
- **Si les horaires ne répondent pas**, ou ne couvrent pas ce jour, les véhicules suivis
  s’affichent toujours, avec « (liste incomplète) » dans le résumé. Si aucun n’arrive non
  plus, l’arrêt dit que les passages sont inconnus, jamais un faux « aucun passage ». Les
  horaires sont redemandés quelques minutes plus tard, puis de moins en moins souvent
  tant que la panne dure.
- **Si le temps réel est en panne** depuis plus de 5 minutes, les horaires prévus prennent
  le relais, avec leur **~** et « (temps réel indisponible) » dans le résumé ; le widget,
  l’action de scène et la ligne d’état le disent aussi. Si les horaires manquent aussi,
  les passages sont inconnus.
- **État des trains et du tramway** : les alertes de service ouvertes, lues
  toutes les 5 minutes (elles sont reconstruites toutes les 5 minutes ; 300
  secondes est l’intervalle le plus court).

Quand un serveur répond par une erreur, est surchargé (HTTP 429, 5xx) ou ne
répond pas, l’intégration le laisse tranquille une minute, puis 2, 4… jusqu’à
6 heures, ou plus longtemps s’il le demande (`Retry-After`, plafonné à 6
heures). Cette pause survit à un redémarrage de l’intégration. Une lecture
ratée ne change rien aux appareils. Les lignes affichent `Inconnu` après environ 3
minutes (3 lectures ratées de suite au moins) ; un arrêt sans temps réel ni horaires
affiche 999, une ligne vide et « Pas de données pour l’instant » après environ 7 minutes.
La ligne d’état de l’intégration dit quand aura lieu le prochain essai, jusqu’à
la prochaine bonne lecture. Les widgets et les actions de scène le disent
aussi. Une ligne perturbée ou rétablie entre-temps lance ses scènes, une fois,
à la première bonne lecture. Après une
panne plus courte, ou due à Gladys, « Passage imminent » peut partir en retard ; au-delà
de 5 minutes, il n’annonce pas les seuils franchis entre-temps.

## Surveiller d’autres arrêts (travail, école…)

Pour un arrêt loin de chez vous :

1. En bas de la page de configuration, cliquez sur **Chercher un arrêt**.
   Tapez une rue, une gare ou le numéro de l’arrêt, ex. « Adelaide Railway
   Station » ou « North Tce ».
2. La réponse liste les arrêts avec leur numéro et la direction de leurs
   lignes, ex. `13294 — Stop D North Tce - North side (281 → …)`.
3. Copiez le numéro (`13294`) dans **Arrêts**, enregistrez, puis ajoutez
   l’arrêt dans l’onglet **Découverte**.

Le numéro est celui à 5 positions écrit sur le panneau de l’arrêt et sur les
pages des arrêts du site de l’exploitant (`…/stops/view/13294`). Une gare et
son arrêt de tramway ont des numéros différents (Adelaide Railway Station est
`16490`, ses arrêts de tramway `17753` et `18513`).

### Pour aller plus loin

Le champ **Arrêts** accepte plusieurs numéros séparés par des virgules, un
filtre de lignes après `@` et un nom après `:`.

| Saisie                     | Signification                                  |
| -------------------------- | ---------------------------------------------- |
| `13294`                    | toutes les lignes qui desservent l’arrêt 13294 |
| `13294@281`                | la ligne 281 seulement                         |
| `13294@281\|288`           | les lignes 281 et 288                          |
| `13294@281:Bus du travail` | la 281, affichée « Bus du travail »            |
| `16490@GAW`                | la ligne de Gawler à Adelaide Railway Station  |
| `17753@GLNELG`             | le tramway de Glenelg à son arrêt du centre    |

Les lignes sont nommées par leur nom court, comme sur les panneaux : `281`,
`H30`, `G10`, et pour les trains et le tramway `BEL`, `GAW`, `GAWC`, `SALIS`,
`OUTHA`, `OSBORN`, `PTDOCK`, `GRNG`, `SEAFRD`, `NOAR`, `FLNDRS`, `GLNELG`,
`BTANIC`, `FESTVL`.

## Ce que contient chaque appareil

**Arrêt :**

- **Prochain passage**, **Passage 2**… : les minutes d’attente. 999 veut dire
  qu’aucun passage n’arrive, ni suivi ni prévu, ou qu’il n’y a pas de données pour
  l’instant (le résumé le précise).
- **Ligne du prochain passage**… : la ligne (« 281 », « GAW »).
- **Prochains passages** : un résumé, ex. `281 3 min · 288 ~25 min` (« ~ » : prévu, non
  suivi).

**Trains et tramway :** pour chaque ligne de train (Belair, Gawler, Outer
Harbor, Grange, Seaford, Flinders) et pour le tramway, un **état** (`Normal`,
`Perturbé`, `Avis` ou `Inconnu`) et le **message** de l’alerte. Une ligne
regroupe ses lignes GTFS : Gawler est `GAW`, `GAWC` et `SALIS` ; Outer Harbor
est `OUTHA`, `OSBORN` et `PTDOCK` ; Seaford est `SEAFRD` et `NOAR` ; le
tramway est `GLNELG`, `BTANIC` et `FESTVL`.

Pas de service, service réduit, retards importants ou alerte grave sont une
perturbation ; toute autre annonce est un avis. En décembre 2026, le flux
marquait chaque alerte d’un effet inconnu et sans gravité : ses alertes
s’affichent alors comme des avis, pas des perturbations. Les alertes qui ne
visent qu’un arrêt ne changent pas l’état d’une ligne. `Inconnu` : le flux des
alertes a plus de 30 minutes (son en-tête avance par pas de 15 minutes), est
daté dans le futur, ou n’a pas pu être lu depuis un moment ; le message de
chaque ligne en donne alors la cause et, après trois lectures de suite, l’état
de l’intégration le dit aussi.

## Scènes

**Déclencheurs :**

- **Passage imminent** : un bus, un train ou un tramway **suivi en direct** passe
  sous 1, 2, 3, 5, 10 ou 15 minutes. Vos scènes existantes continuent de fonctionner, sans
  rien changer, sauf pour un véhicule où personne ne peut monter (fin de sa course, ou
  arrêt de descente seulement) : il n’est plus affiché et ne lance plus de scène.
  Exemple : « quand la 281 est à 5 minutes, allumer l’entrée ».
- **Passage imminent (au choix)** : le même, avec un choix de plus, **Passages pris en
  compte**. « Suivis en direct seulement », le réglage de départ, est le déclencheur
  ci-dessus. « Aussi les passages prévus, non suivis » compte aussi les heures marquées
  **~** : la scène peut alors partir pour un véhicule qui passera bien plus tard, déjà
  passé en avance, ou supprimé. Elle ne part pas pour un véhicule qui n’est plus suivi et
  avait plus de 2 minutes d’avance ou de retard.
- Pour les deux :
  - À chaque passage, un véhicule ne lance qu’une fois la scène pour un même nombre de
    minutes, même si son heure oscille, ou s’il est d’abord prévu puis suivi (redémarrer
    l’intégration l’oublie). Si Gladys refuse l’événement, il est renvoyé une seule fois,
    à la lecture suivante, s’il est encore vrai.
  - Un véhicule déjà sous ce nombre de minutes quand il arrive dans la liste ne lance pas
    la scène, ni un véhicule déjà parti.
  - Après une panne, l’alerte peut partir en retard : écrivez {{minutes}} dans votre
    message, plutôt que le nombre de minutes choisi.
  - La scène reçoit l’arrêt, la ligne, les minutes, **Suivi en direct** (oui/non) et
    **Suivi ou prévu** (en toutes lettres).
- **État d’une ligne modifié** : une ligne est perturbée, revient à la
  normale, ou reçoit un avis. Exemple : « si la ligne de Gawler a un avis,
  m’envoyer un message ». Tant que le flux marque ses alertes d’un effet
  inconnu (cas de décembre 2026), une ligne ne passe jamais `Perturbé` :
  fondez vos scènes sur `Avis`, dont le message porte le titre de l’alerte.

**Actions :**

- **Lire les prochains passages** : ex. un message chaque matin « Votre 281
  passe dans {{minutes}} minutes ({{timing}}) ». Elle donne le premier passage même quand
  il est seulement prévu : **Suivi en direct** et **Suivi ou prévu** le disent, **Suivant
  suivi en direct** le dit pour le suivant. Quand l’arrêt n’est plus desservi, ou que son
  numéro n’est pas du réseau, l’action réussit quand même : le **Tableau des passages**
  (`summary`) vaut « Arrêt plus desservi » ou « Arrêt inconnu : vérifiez son numéro », et
  les nombres (`minutes`, `following_minutes`, `count`) sont **vides**. `count` vaut 0
  seulement quand aucun passage n’arrive, ni suivi ni prévu. Quand les passages sont
  inconnus, ou que la ligne demandée peut manquer à la liste, l’action échoue et ne donne
  aucune valeur. Dans tous ces cas, la condition « `count` = 0 » est fausse.
- **Lire l’état d’une ligne** : renvoie l’état, le message de l’alerte et
  `normal` (vrai ou faux).

## Dépannage

| Message ou symptôme                                                                                     | Que faire                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| « indiquez l’adresse de votre maison »                                                                  | _Paramètres → Maisons_ : placez la maison sur la carte, puis enregistrez à nouveau la configuration.                                                                                       |
| « Gladys n’a pas partagé la position de votre maison »                                                  | Réinstallez l’intégration et acceptez l’accès à la position, ou tapez des numéros d’arrêt.                                                                                                 |
| Rien dans l’onglet Découverte                                                                           | Lisez le message de la page de configuration : il dit ce qui manque.                                                                                                                       |
| « Arrêt inconnu : vérifiez son numéro », « L’arrêt … n’est pas dans la liste des arrêts Adelaide GTFS » | Vérifiez le numéro à 5 positions du panneau. Un arrêt tout neuf arrive avec la version suivante de l’intégration.                                                                          |
| « Adelaide GTFS a mal répondu ces derniers temps : prochain essai dans … »                              | Rien à faire : l’intégration réessaie seule à ce moment ; les arrêts affichent les horaires prévus en attendant, les lignes `Inconnu`.                                                     |
| Un arrêt reste à 999                                                                                    | Aucun passage dans les 16 prochaines heures, ni suivi ni prévu, ou un filtre de lignes qui ne correspond à aucune ligne de l’arrêt.                                                        |
| « Arrêt plus desservi »                                                                                 | Le réseau a supprimé, déplacé ou suspendu cet arrêt. Choisissez-en un autre avec « Chercher un arrêt » ; l'appareil remarche tout seul si l'arrêt est de nouveau desservi.                 |
| « Horaire indisponible »                                                                                | Transitous ne connaît pas cet arrêt pour l’instant, et aucun véhicule suivi n’arrive. Rien à faire : il est redemandé toutes les demi-heures.                                              |
| « (liste incomplète) », « Le service d’horaires (Transitous) ne répond pas »                            | Rien à faire : les véhicules suivis restent affichés, et les horaires sont redemandés.                                                                                                     |
| « (temps réel indisponible) »                                                                           | Rien à faire : les arrêts affichent les horaires prévus (**~**) jusqu’au retour du temps réel.                                                                                             |
| La scène « Passage imminent » ne part pas                                                               | Le véhicule n’était pas suivi en direct (**~**) : prenez « Passage imminent (au choix) » et choisissez « Aussi les passages prévus, non suivis ».                                          |
| Lignes `Inconnu` tôt le premier dimanche d’avril                                                        | Rien à faire : pendant l’heure répétée (de 2 h à 3 h, fin de l’heure d’été), les alertes ne se distinguent pas d’un flux figé depuis une heure ; les lignes restent `Inconnu` jusqu’à 3 h. |

## Vie privée, données et licences

- La position de la maison sert seulement à chercher les arrêts proches, dans
  la liste des arrêts livrée avec l’intégration : elle n’est envoyée nulle
  part.
- Données : Adelaide Metro, Department for Infrastructure and Transport,
  Government of South Australia (gouvernement d’Australie-Méridionale) — le
  GTFS statique (la liste des arrêts, mise à jour à chaque version), les mises
  à jour de trajets et les alertes de service GTFS-Realtime
  ([gtfs.adelaidemetro.com.au](https://gtfs.adelaidemetro.com.au/)), publiées
  sur [data.sa.gov.au](https://data.sa.gov.au/data/dataset/https-gtfs-adelaidemetro-com-au)
  sous la licence Creative Commons Attribution 4.0
  ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Modifications :
  la liste des arrêts ne garde que les numéros, noms et positions des arrêts,
  et laisse de côté les arrêts desservis seulement par les cars régionaux ; le
  texte des alertes est lu du HTML en texte simple. Les données sont fournies
  « telles quelles », sans garantie.
- Adelaide Metro et son logo sont ou peuvent être des marques du gouvernement
  d’Australie-Méridionale ; cette intégration est non officielle, ni affiliée
  ni approuvée par lui, et n’utilise aucun logo.
- Horaires, directions et descriptions des arrêts :
  [Transitous](https://transitous.org/sources/), un service communautaire
  gratuit, à partir des mêmes données.
- Code de l’intégration : licence Apache 2.0.
