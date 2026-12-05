-- Snapshot the starter vocabulary so old installations can apply this backfill independently.
WITH unnamed_members AS (
  SELECT p.account_id, row_number() OVER (ORDER BY p.account_id) AS position
  FROM iveki.profiles p
  WHERE p.display_name = 'Iveki member'
    AND EXISTS (SELECT 1 FROM iveki.identities i WHERE i.account_id = p.account_id)
    AND NOT EXISTS (SELECT 1 FROM iveki.usernames u WHERE u.account_id = p.account_id AND u.is_current)
), words AS (
  SELECT word FROM regexp_split_to_table($words$
    atom proton neutron photon electron muon gluon quark
    plasma ion isotope nucleus molecule polymer crystal alloy
    orbit quasar pulsar nebula galaxy comet asteroid meteor
    solar lunar nova eclipse aphelion zenith nadir albedo
    gravity magnet flux spectrum prism laser optic lens
    quantum spin wave resonance harmonic phase vortex field
    boson fermion neutrino positron axion baryon hadron lepton
    radiation thermal fission fusion inertia momentum entropy energy
    carbon helium xenon argon neon cobalt nickel lithium
    silicon iodine sulfur copper silver aurum oxygen hydrogen
    cell genome helix enzyme protein spore pollen mycelium
    coral lichen moss fern diatom amoeba algae plankton
    strata basalt granite obsidian pumice fossil quartz jasper
    tundra glacier geyser delta ripple current aurora corona
    exoplanet redshift starburst solstice equinox transit penumbra halo
    barycenter apogee perigee azimuth ecliptic graviton soliton dipole
    axiom lemma theorem corollary proof premise conjecture paradox
    vector tensor scalar matrix vertex edge graph node
    angle tangent secant cosine sine radial radius diameter
    circle ellipse spiral torus lattice contour polygon simplex
    cube rhombus tetrahedron octagon rectangle cone sphere cylinder
    integral derivative gradient diagonal normal median centroid boundary
    prime decimal binary digit numeral modulus residue radix
    ratio fraction product divisor quotient factor root power
    sum series sequence interval limit asymptote infinity logistic
    set tuple union complement subset relation domain codomain
    morphism functor sheaf category group monoid semiring topology
    homology cohomology symmetry isometry bijection map kernel image
    metric norm distance scale fractal chaos attractor manifold
    area volume surface measure length curve arc chord
    point plane ray line slope intercept segment sector
    calculus algebra geometry arithmetic trigonometry probability statistic algorithm
    ethos logos pathos praxis nous telos sophia aletheia
    episteme doxa mimesis poiesis ataraxia eudaimonia arete agape
    logic reason insight inquiry dialectic dialogue argument inference
    form idea essence being becoming change motion stasis
    virtue justice wisdom courage temperance wonder curiosity freedom
    meaning language symbol metaphor myth narrative allegory fable
    mind sense belief doubt truth value agency intent
    empiric rational stoic skeptic cynic poet sage seeker
    existence identity memory knowledge harmony balance order beauty
    monad plural singular abstract concrete sublime subtle clarity
    aporia apatheia anamnesis phronesis energeia enigma apothegm maxim
    thought question answer reverie dream vision echo whisper
    compass beacon lantern horizon voyage harbor island summit
    ember cinder glimmer shimmer spark lumen twilight dawn
    brook river ocean tide rain cloud mist frost
    cedar willow aspen laurel lotus ivy orchard grove
    atlas sphinx oracle lyra orion phoenix griffin chimera
    athena apollo artemis hermes iris selene helios eos
    hyperion leto rhea theia zephyr notus boreas eurus
    hera hebe nike gaia nemesis psyche calypso circe
    hecate hestia demeter persephone heracles theseus achilles odysseus
    bellerophon pegasus andromeda cassiopeia perseus ariadne asterion minos
    cronus prometheus epimetheus oceanus tethys dione phoebe astraea
    freya freyr odin thor loki tyr balder bragi
    idun skadi njord frigg vidar sigyn heimdall ymir
    fenrir sleipnir yggdrasil asgard midgard valhalla bifrost jormungand
    ra horus seshat osiris anubis bastet hathor thoth
    maat sekhmet khonsu neith ptah sobek nephthys amun
    enki inanna ishtar nanna shamash marduk tiamat apsu
    anu enlil ereshkigal gilgamesh enkidu shenlong qilin pixiu
    kitsune tanuki kappa tengu kirin suzaku seiryu byakko
    morrigan brigid lugh dagda aengus manannan avalon merlin
  $words$, '\s+') AS vocabulary(word) WHERE word <> ''
), free_pairs AS (
  SELECT first.word || '-' || second.word AS username
  FROM words first CROSS JOIN words second
  WHERE first.word <> second.word
    AND NOT EXISTS (
      SELECT 1 FROM iveki.usernames u WHERE u.username = first.word || '-' || second.word
    )
  ORDER BY random()
  LIMIT (SELECT count(*) FROM unnamed_members)
), ranked_pairs AS (
  SELECT username, row_number() OVER () AS position FROM free_pairs
)
INSERT INTO iveki.usernames (account_id, username)
SELECT m.account_id, p.username FROM unnamed_members m JOIN ranked_pairs p USING (position)
ON CONFLICT DO NOTHING;

ALTER TABLE iveki.profiles ADD COLUMN use_username_as_display_name boolean NOT NULL DEFAULT false;

UPDATE iveki.profiles p SET display_name = u.username, use_username_as_display_name = true
FROM iveki.usernames u
WHERE u.account_id = p.account_id AND u.is_current AND p.display_name = 'Iveki member'
  AND EXISTS (SELECT 1 FROM iveki.identities i WHERE i.account_id = p.account_id);
