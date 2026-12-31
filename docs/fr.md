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
- **Directions et descriptions des arrêts** : Transitous, un service
  communautaire gratuit, interrogé environ une fois par jour et par arrêt (un
  redémarrage de l’intégration redemande).
- **État des trains et du tramway** : les alertes de service ouvertes, lues
  toutes les 5 minutes (elles sont reconstruites toutes les 5 minutes ; 300
  secondes est l’intervalle le plus court).

Quand un serveur répond par une erreur, est surchargé (HTTP 429, 5xx) ou ne
répond pas, l’intégration le laisse tranquille une minute, puis 2, 4… jusqu’à
6 heures, ou plus longtemps s’il le demande (`Retry-After`, plafonné à 6
heures). Cette pause survit à un redémarrage de l’intégration. Une lecture
ratée ne change rien aux appareils ; après environ 3 minutes (3 lectures
ratées de suite au moins), ils affichent 999 et une ligne vide (arrêts),
`Inconnu` (lignes) et « Pas de données pour l’instant » dans le résumé, et la
ligne d’état de l’intégration dit quand aura lieu le prochain essai, jusqu’à
la prochaine bonne lecture. Les widgets et les actions de scène le disent
aussi. Une ligne perturbée ou rétablie entre-temps lance ses scènes, une fois,
à la première bonne lecture. Au-delà de 5 minutes, « Passage imminent »
n’annonce pas en retard les seuils franchis entre-temps.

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
  aucun passage à venir, ou pas de données pour l’instant.
- **Ligne du prochain passage**… : la ligne (« 281 », « GAW »).
- **Prochains passages** : un résumé, ex. `281 3 min · 288 11 min`.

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

- **Passage imminent** : un passage passe sous 1, 2, 3, 5, 10 ou 15 minutes.
  Exemple : « quand la 281 est à 5 minutes, allumer l’entrée ».
- **État d’une ligne modifié** : une ligne est perturbée, revient à la
  normale, ou reçoit un avis. Exemple : « si la ligne de Gawler a un avis,
  m’envoyer un message ». Tant que le flux marque ses alertes d’un effet
  inconnu (cas de décembre 2026), une ligne ne passe jamais `Perturbé` :
  fondez vos scènes sur `Avis`, dont le message porte le titre de l’alerte.

**Actions :**

- **Lire les prochains passages** : ex. un message chaque matin « Votre 281
  passe dans {{minutes}} minutes ». Quand l’arrêt n’est plus desservi,
  l’action réussit quand même : le **Tableau des passages** (`summary`) vaut
  « Arrêt plus desservi », et les nombres (`minutes`, `following_minutes`,
  `count`) sont **vides**. `count` vaut 0 seulement quand aucun passage n’est
  annoncé. Quand Adelaide Metro ne répond pas, l’action échoue et ne donne
  aucune valeur. Dans les deux cas, la condition « `count` = 0 » est fausse.
- **Lire l’état d’une ligne** : renvoie l’état, le message de l’alerte et
  `normal` (vrai ou faux).

## Dépannage

| Message ou symptôme                                                        | Que faire                                                                                                                                                                                  |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| « indiquez l’adresse de votre maison »                                     | _Paramètres → Maisons_ : placez la maison sur la carte, puis enregistrez à nouveau la configuration.                                                                                       |
| « Gladys n’a pas partagé la position de votre maison »                     | Réinstallez l’intégration et acceptez l’accès à la position, ou tapez des numéros d’arrêt.                                                                                                 |
| Rien dans l’onglet Découverte                                              | Lisez le message de la page de configuration : il dit ce qui manque.                                                                                                                       |
| « L’arrêt … n’est pas dans la liste des arrêts Adelaide GTFS »             | Vérifiez le numéro à 5 positions du panneau. Un arrêt tout neuf arrive avec la version suivante de l’intégration.                                                                          |
| « Adelaide GTFS a mal répondu ces derniers temps : prochain essai dans … » | Rien à faire : l’intégration réessaie seule à ce moment ; les appareils affichent 999 / `Inconnu`.                                                                                         |
| Un arrêt reste à 999                                                       | Aucun passage à venir (la nuit), ou un filtre de lignes qui ne correspond à aucune ligne de l’arrêt.                                                                                       |
| « Arrêt plus desservi »                                                    | Le réseau a supprimé, déplacé ou suspendu cet arrêt. Choisissez-en un autre avec « Chercher un arrêt » ; l'appareil remarche tout seul si l'arrêt est de nouveau desservi.                 |
| Lignes `Inconnu` tôt le premier dimanche d’avril                           | Rien à faire : pendant l’heure répétée (de 2 h à 3 h, fin de l’heure d’été), les alertes ne se distinguent pas d’un flux figé depuis une heure ; les lignes restent `Inconnu` jusqu’à 3 h. |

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
- Directions et descriptions des arrêts :
  [Transitous](https://transitous.org/sources/), un service communautaire
  gratuit, à partir des mêmes données.
- Code de l’intégration : licence Apache 2.0.
