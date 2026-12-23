import { hashSeed, rand, type RngHolder } from '../core/rng';
import type { Ancestor, Command, DeathCause, Genome, SimEvent, Species, World } from '../core/types';

/*
 * Templates are one string per line. Placeholders are always filled, with a
 * vaguer phrase when the event lacks the field. {species} and {parent} are
 * always written after "the".
 */
const pool = (s: string) => s.trim().split('\n').map((l) => l.trim());

const BIRTH = pool(`
  {actor} has had a child. Running total: {n}. Nobody was consulted.
  A birth. {actor} looks at the newcomer as if it might be someone else's.
  {actor} adds to the family, which now stands at {kids}.
  New life arrives, courtesy of {actor}. It immediately wants food.
  {actor} has reproduced again. The valley braces itself.
  The miracle of birth. {actor} would like it noted that it was tiring.
  {actor} is a parent once more, with all the qualifications that implies: none.
  Another small one for {actor}. It has the family's vacant expression.`);

const TITAN_BIRTH = pool(`
  {actor} has had a baby titan, {target}. It is already larger than most of the valley and has no idea.
  {target} has arrived, small for a titan and enormous for everyone else. {actor} is exhausted, slowly.
  After a pregnancy no one could measure, {actor} has produced {target}. The ground has noted it.
  {actor} and the new {target} are both fine. The nearby shrubs are less certain.
  A titan is born: {target}. {actor} gives it a long, heavy look of approval.
  Somewhere under {actor}, something very large and very small has begun: {target}, who is, at present, a titan.`);

const DEATHS: Record<DeathCause | 'unknown', string[]> = {
  starved: pool(`
    {actor} has starved after {age}. There was food nearby, in the other direction.
    Hunger takes {actor}, who spent much of {age} walking confidently away from plants.
    {actor} has run out of energy. The plan, such as it was, did not include lunch.
    After {age}, {actor} discovers that eating was not optional.
    {actor} has died of an empty stomach and, one suspects, poor navigation.
    The last meal of {actor} turns out to have been exactly that.
    {actor} lies down after {age}, too hungry to be disappointed.`),
  'old age': pool(`
    {actor} has died of old age after {age}. Against considerable odds, nothing ate them.
    After {age}, {actor} simply stops. It is the most organised thing they ever did.
    {actor} passes peacefully, a luxury few here can afford.
    Old age collects {actor}, who had perhaps forgotten it was coming.
    {actor} has finished, after {age} of mostly wandering about.
    A long life ends. {actor} saw many things and understood very few of them.
    {actor} dies naturally after {age}. The neighbours are unsure what that looks like.`),
  eaten: pool(`
    {actor} has been eaten. Nature calls this recycling.
    After {age}, {actor} joins the food chain at a lower position than hoped.
    {actor} is now lunch. The review was favourable.
    The story of {actor} ends inside somebody else.
    {actor} has been consumed. In fairness, they looked delicious.
    {actor} lasted {age}, then met someone hungry.
    What remains of {actor} is mostly crumbs and a lesson nobody will learn.`),
  poisoned: pool(`
    {actor} ate something purple. That was the whole mistake.
    Poison claims {actor}, who had been warned by the colour.
    {actor} has died of a meal. The meal is fine.
    After {age}, {actor} conducts one final experiment in botany.
    {actor} tried the swamp food. The swamp food won.
    The stomach of {actor} has lodged a formal and fatal complaint.
    {actor} is poisoned, and leaves behind a very useful example for others to ignore.`),
  exposure: pool(`
    The weather has killed {actor}, who was built for somewhere else entirely.
    {actor} dies of exposure, having travelled to a climate and disagreed with it.
    After {age}, {actor} is defeated by temperature.
    {actor} stood in the wrong place for too long. The place did the rest.
    The climate takes {actor}. It does not notice.
    {actor} has expired from the weather, a thing they could have walked away from.
    Wrong coat, wrong biome. Farewell, {actor}.`),
  smitten: pool(`
    {actor} has been smitten, and not in the romantic sense.
    A bolt from above ends {actor}. We saw who did it.
    {actor} is removed by divine intervention, for reasons that remain private.
    After {age}, {actor} attracts the attention of a higher power. Briefly.
    The heavens have reviewed the case of {actor} and were not lenient.
    {actor} is now a small scorch mark. You know what you did.
    Lightning, on a clear day, for {actor}. Suspicious.`),
  meteor: pool(`
    {actor} has been met by a meteor travelling the other way.
    A rock from space ends {actor}, after {age} of never once looking up.
    {actor} was standing exactly where the meteor wanted to be.
    The odds of being struck are tiny. {actor} beat them.
    {actor} is now part of a crater, and frankly most of the crater.
    Space arrives without warning, and {actor} departs the same way.
    {actor} has been flattened by astronomy.`),
  goose: pool(`
    The goose has killed {actor}. There will be no inquiry.
    {actor} has been pecked out of existence.
    After {age}, {actor} meets a goose. Only the goose leaves.
    {actor} made eye contact with the goose.
    The goose claims {actor} and shows no interest in remorse.
    {actor} has fallen to a bird that does not even live here.
    Honk. That was the last thing {actor} heard.`),
  pricked: pool(`
    {actor} ate a cabbage that bit back, in the sense of being all thorns. It was not well thought through.
    After {age}, {actor} has been pricked to death by a vegetable. The vegetable is unbothered.
    {actor} went in for lunch and came out as a cautionary tale. The leaves had barbs.
    The cabbage had thorns. {actor} had an appetite. These two facts did not get along.
    {actor} has died of a salad. A thorny, determined salad.`),
  fought: pool(`
    {actor} has died in a disagreement over blocks. The blocks were not worth it, and nobody is going to say so.
    After {age}, {actor} lost a brawl with a builder in the wrong colour hat.
    {actor} went to defend a fort, or to rob one, and was out-hammered.
    {actor} has fallen in a fight between very small people with very small mallets.
    The quarrel over the fort has claimed {actor}. The fort is, as ever, unmoved.`),
  mobbed: pool(`
    {actor} has been brought down by a crowd. It took all of them and most of the afternoon.
    After {age}, {actor} is defeated by sheer numbers and a very rude queue.
    A mob has felled {actor}. No single biter will admit to being the one.
    {actor} falls. Nobody hurt it much; there were simply a great many of them.
    The titan {actor} has been nibbled to death, in the way an iceberg is nibbled by a lot of ducks.
    {actor} is down. The mob is as surprised as anyone, and slightly embarrassed.`),
  rival: pool(`
    {actor} has been shot down by the other tribe's guns. The crew are being very brave and very quick about it.
    The rivals' cannons have found {actor}. It was a long and well-mannered duel, right up to the end.
    {actor} has fallen to a rival titan across a field of cannon smoke, with nobody close enough to shake a fist at.
    {actor} is dead, killed by the other tribe. The fort is on the move and will shortly change ownership.`),
  unknown: pool(`
    {actor} has died after {age}. The cause is unrecorded and probably embarrassing.
    {actor} is gone. Nobody saw anything.
    The life of {actor} concludes without explanation.
    {actor} has stopped, permanently and for reasons unclear.
    We lose {actor}, though to what, we could not say.
    {actor} has died. The paperwork is incomplete.`),
};

/** How often a death is worth a line; unlisted causes always are. */
const DEATH_KEEP: Partial<Record<DeathCause | 'unknown', number>> = {
  starved: 0.12, 'old age': 0.25, eaten: 0.12, poisoned: 0.3, exposure: 0.2, meteor: 0.35, pricked: 0.4, fought: 0.6, unknown: 0.2,
};

const KILL = pool(`
  {actor} has killed {target}. Table manners are not expected.
  {actor} attacks {target}, and it goes well for exactly one of them.
  A successful hunt. {actor} looks surprised. {target} looked more so.
  {actor} has turned {target} into groceries.
  The dispute between {actor} and {target} is now settled.
  {target} has been downgraded from neighbour to snack by {actor}.
  {actor} strikes. Somewhere in there was a decision, made by a very small brain.
  {actor} has ended {target}, and will tell no one, lacking the vocabulary.`);

const GUARDED = pool(`
  {actor}, a cabbage guard no bigger than a pea, has seen off {target}. The cabbage is, as ever, unaware.
  {target} overgrazed. {actor} had a small spear and a large sense of duty.
  A cabbage guard has finished {target}. The cabbage rustled approvingly.
  {actor} bit {target} until {target} was done eating. This took a while, and then it did not.
  {target} came for the cabbage. {actor}, a bug in a helmet, objected, and won.
  The cabbage has a guard, the guard has a spear, and {target} has run out of options.`);

const GUARD_HATCHED = pool(`
  A cabbage has hatched a guard. It is tiny, helmeted and already looking for someone to bite.
  Something small and green-helmeted has crawled out from under a cabbage leaf. It has a spear. It is on duty.
  {actor} has hatched on a big cabbage and taken up a post on the rim. The overgrazers have been warned, in a small way.
  The cabbage has grown a guard. Nobody asked it to; it simply felt that the leaves needed protecting.`);

const VINE_SPROUTED = pool(`
  A cabbage has sent a vine out across the ground, and a small cabbage now sits at the end of it. The parent is not worried.
  The cabbage has sent a child out into the world and is not worried about it.
  A vine has reached its destination and produced a cabbage. Nobody was consulted.
  Somewhere past the leaves, a baby cabbage has sprouted on the end of a vine. It is already planning its own.
  The cabbage has expanded by one cabbage, using a rope of its own leaf. This is how it gets everywhere.`);

const MOTHER_BORN = pool(`
  One cabbage at the heart of the patch has decided to be a mother cabbage. Her name is {actor}, and she is going to be enormous.
  {actor} has become the mother cabbage. She is the size of a small hill and expects to be the size of a large one.
  The patch has chosen its centre: {actor}. All the other cabbages are, in the end, her relatives.
  A mother cabbage has begun to swell. She answers to {actor}. The vines are already taking notes.
  {actor} has been recognised as the mother of the patch. Nobody voted. Cabbages do not.`);

const MOTHER_DESTROYED = pool(`
  {actor}, the mother cabbage, has been eaten down to the stalk and then past it. The patch is quiet.
  It is over for {actor}. The mother cabbage fed a great many creatures, which is the other thing cabbages are for.
  {actor} is gone. Her children carry on, in their small way, and some of the eaters look slightly guilty.
  The mother cabbage {actor} has been finished off. There is a very large empty space where a cabbage used to be.
  {actor} has fallen, and the ground where she stood has gone strangely flat. Moment of silence, then lunch.`);

const SEASONS: Record<string, string[]> = {
  winter: pool(`
  Winter has arrived. The meat is delighted.
  It has gone cold. Everything that was dead and edible will now stay that way, which the carnivores consider a public service.
  Winter. The tundra is making plans and the grass is not invited.
  The year has turned over to winter. Nobody has a coat, and some have never had a thought either.`),
  spring: pool(`
  Spring has arrived. The ice is cooling its heels and the meat has resumed going off.
  It is spring. The frost is retreating with the air of someone who will be back.
  Spring. Things thaw, things sprout, things get eaten before either has finished.
  The year has gone mild again. Everyone is pretending they enjoyed the cold.`),
  summer: pool(`
  Summer has arrived. Leftovers have a shelf life measured in minutes.
  It is summer, and hot. The desert is leaning over the fence to see what is on the other side.
  Summer. The lakes are getting smaller and the creatures are getting grumpier.
  The heat is on. Anything that was meat is now, briefly, a problem.`),
  autumn: pool(`
  Autumn has arrived. The heat has gone and the desert is pretending it was never here.
  It is autumn. Things cool, things drift, and everyone remembers they should have saved something.
  Autumn. A lull, and then the cold comes back for its things.
  The year has tipped towards winter. The cabbages look unbothered, because they are cabbages.`),
  frost: pool(`
  The tundra has advanced. Where there was grass there is now a thin, confident layer of frost.
  Frost has crept out of the tundra and taken some of the meadow. It says it will give it back in spring.`),
  drought: pool(`
  A lake has started to evaporate, and the heat has lent the shore some mud. The fish, had there been any, would have been told.
  The water has retreated from its edge. Where it stood there is now swamp, and swamp is not a place anyone chose.`),
};

const PATCH_FORMED = pool(`
  The first cabbage patch has formed. The grass around the big cabbages has gone a darker, lusher green and is not taking questions.
  Around the largest cabbages the ground has turned thick and bluish. This is now a patch, and it intends to stay one.
  Grass has given up and become cabbage patch. The cabbages are, in their way, delighted.
  A cabbage patch has appeared. It is cooler under the leaves, and everything grows a little faster. The cabbages did this on purpose.`);

const CANNONED = pool(`
  A cannon on {actor} has fired and {target} is no longer a problem.
  {target} was in range of {actor}'s crew. This was, briefly, a mistake.
  Boom. {target} has been removed by the builders aboard {actor}, who are rather pleased.
  The crew of {actor} fire a cannon at {target}. It goes in the loud, final way.
  {target} wandered up to a walking fort. The walking fort had cannons.
  Someone aboard has hit {target} with a cannonball, on a first attempt, to general disbelief.`);

const SHARE = pool(`
  {actor} shares food with {target}. We are as startled as you.
  In a shocking display of manners, {actor} feeds {target}.
  {actor} gives {target} some energy and receives nothing, not even a thank-you.
  Kindness has been observed. {actor}, towards {target}. We have the footage.
  {actor} splits a meal with {target}, against all financial advice.
  {target} is hungry. {actor}, for once, does something about it.
  A tender moment between {actor} and {target}. It will not last.`);

const FIRST_MEAL = pool(`
  History is made: {actor} has deliberately eaten something. The first meal in this world.
  {actor} discovers food. Others had been walking past it all morning.
  The first meal ever. {actor} appears to recommend it.
  {actor} puts something in their mouth and, astonishingly, it is the right something.
  A breakthrough. {actor} has invented lunch.
  {actor} eats. Civilisation can now begin, or at least snacking.
  First meal of the world goes to {actor}, who does not grasp the honour.`);

const FIRST_KILL = pool(`
  {actor} has made the first kill. Things were nice while they lasted.
  Violence arrives, and {actor} is holding the door for it.
  The first creature to kill another: {actor}. Their parents had such hopes.
  {actor} has discovered that neighbours are made of food.
  An ugly first. {target} is gone, and {actor} is looking at everyone else differently.
  {actor} invents predation. There is no patent office.
  Until today nobody had been murdered. Well done, {actor}.`);

const FIRST_SEX = pool(`
  {actor} and {target} have had the world's first sexual reproduction. It was brief and confusing.
  For the first time, it takes two. {actor} found {target}, and neither ran away.
  Romance is invented by {actor}. {target} was also there.
  The first couple: {actor} and {target}. Splitting in half is suddenly old-fashioned.
  {actor} has declined to reproduce alone, the first ever to be so picky.
  A historic courtship between {actor} and {target}, conducted mostly by standing nearby.
  {actor} and {target} pool their genes, with no idea what they are doing.`);

const SPECIATION = pool(`
  A new species: the {species}. It is very like the old one, but insists otherwise.
  The {species} has split from the {parent}. Family gatherings will be awkward.
  Enough small mistakes have accumulated to call it the {species}.
  Science welcomes the {species}. The {species} does not notice.
  After much mutation, the {parent} has produced something it cannot explain: the {species}.
  Behold the {species}, a bold new way of being slightly different.
  The {species} now exists. We have prepared a small plaque.
  A branch sprouts from the {parent}. We are calling it the {species}.`);

const EXTINCTION = pool(`
  The {species} is extinct. The last one had no idea.
  We bid farewell to the {species}, which will be missed by scientists and, briefly, predators.
  That was the last of the {species}. Please update your notes.
  The {species} has left the gene pool and will not be getting back in.
  Extinction for the {species}. It tried several things, mostly the same thing.
  There are now no members of the {species}, which is the fewest you can have.
  The {species} ends here, a bold experiment with a clear result.
  Gone: the {species}. Somewhere, a niche sits vacant and slightly relieved.`);

const POPULATION = pool(`
  Census time: {creatures}. Each believes itself the main one.
  The land now holds {creatures}, give or take a corpse.
  Population report: {creatures}. Housing remains unregulated.
  We count {creatures}. We counted twice, because they will not stand still.
  The headcount reaches {creatures}. Heads vary in quality.
  There are presently {creatures} out there, nearly all of them hungry.
  Latest figures show {creatures}. Make of that what you will.`);

const RECORD_OLDEST = pool(`
  {actor} is now the oldest creature alive, mainly by not dying.
  A crown for {actor}, our most elderly resident. They have seen several bushes.
  {actor} takes the title of oldest living thing and shows no sign of wisdom.
  The new elder is {actor}. Younger creatures may consult them, at their own risk.
  {actor} has outlasted everyone currently breathing.
  Seniority passes to {actor}, who has done nothing to earn it except persist.`);

const RECORD_DEADLIEST = pool(`
  {actor} is now the deadliest creature in the land. Please do not congratulate them up close.
  The most dangerous animal alive is currently {actor}.
  {actor} leads the kill count, a list nobody should want to lead.
  Neighbours of {actor}: this is your notice to move.
  A new apex menace has emerged, and it answers to {actor}. Or rather, it does not answer.
  {actor} has the worst record in the valley, and seems pleased about it.`);

const RECORD_PARENT = pool(`
  {actor} is now the most prolific parent, with {kids}. Names are running out.
  With {kids}, {actor} takes the family record.
  {actor} has {kids}, more than anyone, and remembers none of their birthdays.
  Top parent: {actor}, on {kids}. A party hat has been issued.
  {actor} leads the breeding tables with {kids}.
  Nobody has more offspring than {actor}: {kids}, and counting.`);

const RECORD_OTHER = pool(`
  {actor} has set a record. We are checking what for.
  A record falls to {actor}, who was not trying.
  {actor} is now officially the most something.
  History notes an achievement by {actor}, details to follow.
  {actor} has done something nobody alive has done as much.
  A new record holder: {actor}. There is no prize money.`);

const FELLED = pool(`
  {actor} has brought down {target}. It took three triangles and a plan.
  {target}, the unbeatable box, has been beaten by geometry. Credit goes to {actor} and friends.
  The brute {target} is no more. {actor} and two other triangles are being insufferable about it.
  Three small triangles agreed on something. {target} did not survive the meeting.
  {target} feared nothing, which was the mistake. {actor} and company pointed out the oversight.
  Strength in numbers: {actor}'s pack has toppled {target}.`);

const STOMPED = pool(`
  {actor} has stomped {target} flat. The titan did not look down.
  {target} met {actor}, who is the size of a hill and had not noticed. Corners are not a defence against that.
  {actor} sat on {target}, apparently by accident. The box is no more.
  A brute has been trodden on by {actor}. It will be talked about.
  {actor} took a step. {target} was under it.
  For once the large square was the small one. {actor} is gentle, except about that.`);

const CRUSHED = pool(`
  {actor} has flattened {target}. The box did not even slow down.
  {target} was smaller than {actor}, and so became lunch.
  {actor}, a cube with ambitions, has eaten {target}.
  {actor} ate {target}. Corners were involved.
  Somewhere a box has had a snack: {target}.`);

const STEAL_FIRST = pool(`
  {actor} has made off with a block and set it down in a nest. The first theft in the world, and it was tidy.
  A block has gone missing. {actor}, a magpie, was last seen looking pleased with itself.
  Crime arrives in the valley: {actor} has stolen a plank, or possibly a stone, and is already planning the next.
  {actor} has committed a small crime, and filed it under "collecting".
  The first theft is on record. The magpie has no comment, and a shiny new stone.`);

const STEAL_AGAIN = pool(`
  {actor} has taken another block home. The builders have noticed, and are saying nothing yet.
  Another block has gone missing, and {actor} has been seen whistling.
  {actor} flies off with a fort's worth of ambition, one block at a time.
  A pile is a little smaller than it was. {actor} is, as ever, innocent.
  The builders have counted their blocks twice. {actor} has counted them three times, and has some.
  {actor} adds to a nest that is no longer strictly a nest but a small and illegal quarry.`);

const STEAL_RIVALS = pool(`
  A {target} builder has walked off with a block from the other tribe's fort. The fort has noticed, and so has everyone else.
  The {target} tribe is stealing. {actor} has a block that was not theirs this morning, and a look of complete innocence.
  {actor} of the {target} tribe has carried a block home from the neighbours. Relations are described as "frank".
  Theft between tribes has begun. {actor}, in {target}, would like it known that it was a loan.
  A block is missing from one fort and present in another. {actor} wears {target} and is whistling.
  The {target} tribe has found out that someone else's blocks are the same as your own, only free. {actor} leads the way.`);

const BUILD_CAPTURE = pool(`
  The fort is now under new management. The management is {target}.
  A fort has changed hands and kept all its blocks. It is now flying {target}, and nobody asked the fort.
  The {target} tribe has walked into a fort in numbers and stayed. The old tenants have been asked to leave, in a loud voice.
  Possession is nine-tenths of the law, and the {target} tribe now has all ten tenths, in the form of a fort.
  The walls are the same walls. The banner is {target}. The builders inside have changed, and they were not consulted.`);

const BUILD_FIRST = pool(`
  {actor} has set down the first block in the world. The foremen have unionised on the spot.
  A block has been placed. By {actor}. Paperwork for the second block is already being filed.
  {actor} laid the first block, and a hard hat was handed round to mark the occasion.
  The first block of a fort goes down. {actor} has asked, politely, for a tea break.
  Construction begins. {actor} insists the foundations are "mostly level".
  {actor} places one block. There is a short, solemn health and safety briefing.`);

const BUILD_READY = pool(`
  A fort has reached twelve blocks and is, in the builders' words, "basically a castle".
  The fort is ready to be carried off. The builders stand back to admire the scaffolding.
  Twelve blocks high, one flag, no planning permission. The fort is ready.
  Building inspectors have signed off a fort. Nobody has ever seen them do that before.
  A fort stands finished, or finished enough. The crew has gone to look for a very large friend.
  The builders have a fort. They are now eyeing the nearest large thing with a flat back.`);

const BUILD_LOADED = pool(`
  {actor} stood very still while a fort was hoisted onto its back. The builders have called it "a flat-pack castle".
  The fort is aboard. {actor} has been asked not to sneeze for the rest of the afternoon.
  {actor} now has a castle on its back and a tiny crew arguing about where the kettle goes.
  Loading complete: one titan, one fort, several builders who insist they "meant to climb up there".
  {actor} sets off with a fort strapped on. The builders wave from the battlements.
  A fort has been heaved aboard {actor}, with a great deal of shouting and one lost hard hat.`);

const BUILD_ORPHANED = pool(`
  {actor} is gone, and the fort has been left on the ground. The builders are holding a very small funeral.
  The titan has fallen, and the builders are standing around their fort like people whose bus has not come.
  With {actor} gone, the crew are back on foot. The fort is now, technically, a garden shed.
  {actor} is no more. The builders climb down, dust off their hats and start asking about the next titan.`);

const BUILD_TOPPLED = pool(`
  {actor} has gone down, and the fort has come apart like a box of very expensive bricks.
  The fort is in pieces. The builders are in pieces too, but fewer and in a better mood.
  {actor} falls and the castle falls with it. The builders land in a heap and demand a recount.
  Timber. {actor} has toppled, and the fort is scattered across the grass.
  What was a fort is now a pile of loose blocks and some very firm opinions about titans.
  {actor} is down. The crew stand up slowly, brush themselves off and start looking for blocks.`);

const BUILD_DEFECTED = pool(`
  {actor} is down, and its fort with it. {n} builders looked at the pile, looked at {target}, and have changed hats without a word.
  The fort on {actor} has toppled. {n} survivors have walked over to {target}, which has a perfectly good fort and, apparently, better snacks.
  {n} builders have left the ruins of {actor} for the crew of {target}. Loyalty, they say, is a flat-pack thing.
  With {actor} gone, {n} builders have defected to {target}. The paperwork was a handshake and a new armband.`);

const BUILD_HANDOVER = pool(`
  {actor} is failing, and has quietly passed its fort and {n} builders across to {target}. Nobody asked the fort.
  A handover: {actor} lowers its back, {target} raises its own, and {n} builders step across with their hats in their hands.
  The castle changes titans. {actor} is too tired to carry it; {target} has agreed, with the usual silence.
  {n} builders have moved house from {actor} to {target}, furniture and all. The move took one stride and no planning.
  {actor} hands the fort on to {target}. The crew call it "a very tall removal".`);

const BUILD_DUEL_HOME = pool(`
  {actor} has opened fire on {target}, and hit. The yellow crew cheer; the red ones are being less enthusiastic about the whole idea.
  The first shell from {actor} has found {target}. A duel between titans has begun, at a respectful distance.
  {actor} lands a hit on {target}. That is a cannonball between tribes, and nobody is going to forget it.
  {target} has been struck by a shell from {actor}. The titans face each other and think about what comes next.`);

const BUILD_DUEL_RIVAL = pool(`
  {actor} has opened fire on {target}, and hit. The red crew cheer; the yellow ones are being less enthusiastic about the whole idea.
  The first shell from {actor} has found {target}. The rivals have started a duel, at a respectful distance.
  {actor} lands a hit on {target}. The other tribe is not just here to look at the cabbages.
  {target} has been struck by a shell from {actor}. Two walking castles now disagree in public.`);

const BUILD_UPGRADE = pool(`
  The crew of {actor} has spent a stack of blocks on better cannons. The first upgrade is {target}. The blocks will not be missed, they say.
  {actor} now has improved {target} on its cannons. A foreman has written "much better" on the receipt.
  Somebody aboard {actor} has bolted brass onto a cannon. The upgrade is {target}, and the brass is for morale.
  The builders of {actor} have traded part of a wall for a better gun: {target}. They are very pleased with the arithmetic.`);

const BUILD_TAKEN = pool(`
  {actor} is down, and {target} has taken the fort and {n} builders with it. They changed hats on the way up.
  The fort on {actor} has changed owners in the fall: {target} caught it, along with {n} builders who now fly a different banner.
  {target} has walked up to the fallen {actor} and taken the fort. {n} builders have joined the winning tribe, with some reluctance and a new armband.
  A capture: the castle of {actor} now stands on {target}'s back, with {n} surprised builders and a new flag.
  {actor} has fallen and {target} has collected the pieces, {n} builders and the fort included. Nobody asked the builders either.`);

const BUILD_RIVALS_GONE = pool(`
  There is no one left of the rival tribe. The valley is quieter, the cabbages are undisturbed and nobody is looking pleased.
  The last of the rivals has gone. The home tribe has the world back, and is not sure what to do with it.
  The rival tribe is no more. Their banner is somewhere on the ground and nobody is going to pick it up.`);

const BUILD_HOME_GONE = pool(`
  There is no one left of the home tribe. The rivals have the valley, and no one to be rivals with.
  The home tribe has gone. The red banner now flies over an empty and very large garden.
  Nobody is left of the first tribe. The rivals have won, if that is the word for it, and have nobody to say it to.`);

const BUILD_MONUMENT = pool(`
  A monument to {actor} has been completed. It is a stone titan, which is mostly the same except for the movement.
  The builders have finished a memorial to {actor}: a titan, in stone, standing perfectly still for the first time.
  {actor} now has a monument. It is smaller than {actor} and a great deal more punctual.
  The memorial to {actor} is done. The builders stand back, admire it and then ask what else needs lifting.
  There is now a statue of {actor} in the valley. It has the right shape and, for once, none of the appetite.`);

const JOB_MAINTAIN = pool(`
  {actor} and two or three others are walking the wall of {target}'s fort with hammers. Nothing is broken yet; they are looking.
  A repair crew has taken over the fort on {target}'s back. They hammer, step back, nod, and hammer something else.
  {actor} leads a maintenance crew round {target}'s fort, tapping each plank to see which one is lying.`);

const JOB_CLEAN = pool(`
  Some of the crew have lowered themselves down {target}'s flank on ropes with brushes and buckets. The titan has not been asked and is holding very still.
  {actor} and a few others are scrubbing {target}. It is, by general agreement, the largest bath in the valley and the only one with a view.
  A cleaning party is rappelling down {target}. They brought soap. The titan brought most of the dirt.`);

const CLEAN_DONE = pool(`
  {target} is clean. The cleaners climbed back up the ropes, looked down at their work and then at each other, and nobody mentioned the next one.
  The scrubbing of {target} is finished. It sparkles in a way it did not ask for and plainly enjoys.`);

const TITAN_TICKS = pool(`
  {target} has parasites. They are very small, very numerous and extremely comfortable.
  Ticks have moved onto {target}. The titan has not noticed, which is the problem.`);

const MAGPIE_DROPPINGS = pool(`
  A magpie has left a dropping on {target}. It is a small white mark on a very large animal, and the magpie has the air of a bird who meant it.
  {actor} flew over {target} and made a comment. It will need scrubbing.
  Bird droppings on {target}, courtesy of {actor}. The titan is too large to be bothered and too large to reach.`);

const SHELTER_AWNING = pool(`
  It is hot, so the crew on {target} have strung up awnings. The shade is excellent and mostly occupied.
  {target}'s fort has grown awnings. The builders now work in the shade, which is to say they sit in it.
  Faced with the heat, the crew on {target} spent some blocks on cloth and poles. The blocks were not consulted.`);

const SHELTER_ROOF = pool(`
  It is cold, so the crew on {target} have put roofs on their fort and lit a stove. A chimney has appeared; so has a queue.
  {target}'s fort now has little roofed huts with smoke coming out of them. The builders have moved in and see no reason to leave.
  The crew on {target} have spent blocks on roofs and a stove. Everyone agrees it was worth it, from inside.`);

const JOB_FARM = pool(`
  {actor} and friends have taken up farming. They have no plans for the cabbages beyond being near them in a purposeful way.
  A farming crew, led by {actor}, is watering a seedling. The seedling has made no promises.
  {actor} has planted a cabbage. The crew now stands around it, as if that speeds anything up.`);

const JOB_HAUL = pool(`
  {actor}'s crew are hauling blocks up to {target}'s fort by rope. {target} has not been asked and is not helping.
  Up goes a block, down goes a builder, and a rope hangs from {target} like a very long opinion.
  A haul team, led by {actor}, is ferrying blocks to {target}. Everyone is very serious about the rope.`);

const BUILD_FUNERAL = pool(`
  The builders have heard that {actor} is gone, and are measuring up a spot for something suitably large.
  {actor} has fallen. A small, hard-hatted funeral is being organised, mostly by clipboard.
  The builders take their hats off for {actor}, then put them back on, because there is a monument to plan.`);

const OLD_AGE_TITAN = pool(`
  {actor} has died of old age after {age}. The ground has taken the weight with obvious relief.
  After {age} of slow, enormous living, {actor} has stopped. The valley is very quiet and rather bigger.
  {actor} lived {age}, which for a titan is a respectable outing. It leaves a corpse the size of a hill.`);

const BUILD_GRANDFATHER = pool(`
  The oldest titan has been walking for so long that people have started calling it Grandfather. The titan has not been consulted.
  {actor} has grown, again, and carries a fort, and a crew, and now a forest. Everyone agrees this is what Grandfather looks like.
  There is a new Grandfather in the valley. It is larger than the old one, greyer, and has trees on it. Nobody gave notice.
  {actor} has become the Grandfather. The title comes with four forts, a crew of sixty and no extra pay.
  Things have got out of hand on the back of {actor}: the moss has become a wood, and the wood is thinking of becoming a village.`);

const DEATH_GRANDFATHER = pool(`
  {actor} has died after {age}. The valley stands still for a moment, partly out of respect and partly because it is now very empty.
  Grandfather is gone. {actor} lived {age} and carried a fort, a crew and a forest, and put down none of them until the end.
  After {age}, {actor} has stopped walking. The forest on its back will stay a little longer than the titan did.
  {actor} has died after {age} of being enormous. The builders have taken their hats off, and have started on a very large plan.`);

const BUILD_SEEDS = pool(`
  The grandfather titan has left a small forest behind it. It did not mean to.
  Something has sprouted in the grandfather titan's footprints. The titan is already some way off and has no comment.
  A line of saplings now marks where the grandfather titan walked. It has not looked back.`);

const PACK_FORMED = pool(`
  Hungry carnivores have noticed that {target} is very large. {actor} is organising the lunch.
  A pack is forming around {target}. Nobody has said the word "dinner", but everybody is thinking it.
  The meat-eaters have counted themselves and {target}, and decided the numbers are in their favour.
  {actor} has gathered a hungry crowd. They are looking up at {target} in a way that does not bode well.`);

const ARRIVAL: Record<'brute' | 'darts' | 'slab' | 'titan' | 'builders' | 'magpies' | 'hunters' | 'rivals', string[]> = {
  rivals: pool(`
    A second castle has appeared on the horizon. It belongs to {target}, and it is also on a titan. Nobody is pleased.
    {target} has arrived at the edge of the map with a fort, a crew and a banner in a colour nobody asked for. The neighbours have been informed.
    There is another titan out there, and it is {target}. It is carrying another fort and looking at the first titan in a way that suggests a long and polite rivalry.
    A rival tribe has turned up behind {target}. They are built like us, they are loaded like us, and they would like it noted that they got here second.
    {target} and a crew in the wrong colour have walked in from the edge of the world. It is not clear who invited them, but the cannons have been dusted.`),
  hunters: pool(`
    A rumour has reached the carnivores that {target} is very large, and very edible. A party has set out.
    A very serious party of blobs has arrived at the edge of the map. They have brought nothing but appetite, and they know where {target} lives.
    Word has spread among the meat-eaters. Several of them have turned up with the look of professionals, and {target} on their minds.
    A hunting party has crossed the border. They are tall for blobs, and they are not here for the cabbage.
    The carnivores have sent for reinforcements. The reinforcements have heard about {target}.`),
  magpies: pool(`
    A pair of magpies has landed. They are eyeing the nearest shiny thing, and the second-nearest.
    Two blue-black birds have flown in, and everything small and unattended has just become a target.
    Magpies at the edge of the map. They are making a list of what is worth taking.
    A flock of two magpies has arrived, with plans for other people's blocks.`),
  builders: pool(`
    Three small creatures in yellow hard hats have turned up. They have a clipboard and a plan.
    A crew of builders has arrived, already asking where the nearest forest is.
    Hard hats on the horizon. A building crew has wandered in, with opinions about drainage.
    Three builders appear at the edge of the map. They are on a tea break.`),
  titan: pool(`
    A titan has wandered in. It is enormous, it is polite, and it is looking for cabbage.
    Something the size of a house is grazing at the edge of the map. It means no harm.
    A great gentle blob has arrived, with far too many eyes.
    The ground shakes slightly. A titan is out for a stroll.`),
  slab: pool(`
    A giant slab of ham has fallen from the sky. Nobody is going to ask why.
    There is suddenly an enormous ham. It has a flag in it. The locals are thrilled.
    Something vast and delicious has landed, and it came with a tiny flag.
    A ham the size of a shed arrives. It will not last the week.
    The sky has delivered a gigantic slab of meat. Do not question it.`),
  brute: pool(`
    A large square creature has wandered in. It looks like it eats things.
    A brute has arrived. It has corners and an appetite.
    Something boxy has joined the ecosystem. The ecosystem did not vote on it.
    A cube on legs enters the valley. Everyone smaller is advised to look busy.`),
  darts: pool(`
    Three small triangles have turned up, which is the sort of thing the boxes should worry about.
    A pack of darts arrives. They are tiny, pointy, and plainly up to something.
    Triangles, in a group of three, have wandered in. Geometry takes sides.
    Three darts appear at the edge of the map and immediately start planning.`),
};

const DISASTER = pool(`
  A meteor. Those underneath are advised to have been elsewhere.
  Something large and on fire has arrived from above.
  A meteor strikes. The survivors agree never to discuss it, being unable to.
  The sky has thrown a rock. It is not the first time and it is never polite.
  Impact. One region has been redecorated, at speed.
  A visitor from space, staying only long enough to leave a hole.
  A meteor lands, and natural selection briefly becomes a matter of address.`);

const GOOSE = pool(`
  A goose has arrived. It is not part of this ecosystem and does not care.
  There is a goose. Nobody ordered a goose.
  The goose is here, with opinions.
  A visiting goose surveys the valley and finds everyone in it offensive.
  Honk. The scientific term for this is a problem.
  A goose descends. Natural selection now includes a bird with a grudge.
  The goose walks among them, unbothered by evolution, having finished it.`);

const SOUP = pool(`
  A suspicious soup has appeared. Who made it is not a question we ask.
  There is soup. It is warm, unexplained and faintly humming.
  An unattended soup. Those who sip it may have unusual grandchildren.
  The primordial soup is back for a limited run.
  A bowl of something has materialised. The creatures, having no standards, approach.
  Soup of the day: mutation.
  Somebody has left soup lying about. Genetics will never forgive them.`);

const RAIN = pool(`
  It is raining. The plants are thrilled and the rest are merely wet.
  Rain arrives, bringing salad.
  A generous downpour. Expect greenery, then crowds.
  The heavens open, for once without lightning.
  Rain. Every seed in the valley takes it personally, in a good way.
  Water falls from the sky, and the buffet restocks.
  A shower passes over. No creature owns an umbrella.`);

const GOD: Record<Exclude<Command['type'], 'giant'> | 'brute' | 'darts' | 'slab' | 'cabbage' | 'titan' | 'builders' | 'magpies' | 'guards' | 'unknown', string[]> = {
  guards: pool(`
    You have dropped two cabbage guards. They are tiny, helmeted and already looking for a cabbage to be loyal to.
    A pair of small armoured bugs lands, with spears. Their entire job is a vegetable, and they take it seriously.
    Cabbage guards have been issued. They have no pension, no rank, and one very important leaf.
    Two guards arrive, helmets first. Somewhere an overgrazer feels a draught.
    You have added guards. If there is no cabbage nearby they will wander off, looking dignified and confused.
    Two bugs in helmets report for duty. The duty is a cabbage, and it is not clear it knows.`),
  magpies: pool(`
    A pair of magpies has been released. Within a minute something small has gone missing.
    You have added magpies. Local jewellery is, as a precaution, being hidden.
    Two magpies arrive and at once begin to hoard. Nobody can say what.
    The magpies have committed a small crime, and they have not even settled in yet.
    Magpies have been introduced. They have asked what is shiny, and also what is not nailed down.
    A pair of birds appears, with the quiet confidence of the unaccountable.`),
  builders: pool(`
    A crew of builders has been dropped in. They are wearing hard hats, and fully intend to keep them on.
    Three builders arrive, already forming a union and a queue for tea.
    You have supplied a building crew. Health and safety was not consulted, but they brought their own.
    Hard hats descend from the heavens. The builders have a lot of questions about scaffolding.
    A small crew arrives with a spirit level and no sense of scale.
    Builders have been created. Within a minute they have held a meeting about it.`),
  blocks: pool(`
    A pile of wood and stone has been delivered. No one signed for it.
    You drop a stack of blocks. Somewhere, a builder's eyes light up.
    Building materials arrive from above. The health and safety officer asks you to use the proper channels.
    Planks and stone, unattended. In construction this counts as an invitation.
    A fresh delivery of blocks. The builders accept it, and will complain that it is the wrong grade.
    You have left materials lying around. The union calls it a welcome gesture.`),
  food: pool(`
    Food has appeared from nowhere. The creatures do not ask questions.
    A snack falls from the heavens. Somebody is feeling generous.
    You have provided catering. It may or may not agree with them.
    Fresh provisions materialise, undermining the entire concept of effort.
    A mysterious benefactor has set the table.
    Manna, or something like it, is delivered to the valley.`),
  resize: pool(`
    A titan has been resized. It did not consult the titan.
    You adjust a titan's size. The horizon adjusts with it.
    The titan is now a different amount of titan. Nobody checked the doorways.
    A god fiddles with a titan's dimensions. The grass takes notes.
    The titan is made larger or smaller, depending on who is standing near it.
    A titan finds itself a new size and carries on grazing, unbothered.`),
  titan: pool(`
    You have set down a titan. It is vast, peaceful, and already thinking about cabbage.
    A giant blob lands softly. The ground does not.
    A gentle giant arrives. Brutes everywhere have remembered an appointment elsewhere.
    You make a titan, and no one is the same size as before.`),
  slab: pool(`
    You have placed a giant slab of ham in the valley. It has a small flag in it, for reasons of ceremony.
    A colossal ham descends. Nobody asked for it, and nobody is leaving.
    Behold, a slab of meat the size of a small hill. The carnivores have begun to pray.
    You have delivered a ham of great scale. Dinner is, for once, an event.`),
  fertilise: pool(`
    You have applied fertiliser. The cabbage has grown six days in a second and would like a word about it.
    A miracle of agriculture occurs. The cabbage is now enormous and has not been told why.
    You have given a cabbage fertiliser. It has been given ideas, and a lot of extra leaf.
    Fertiliser was applied. The cabbage swelled, rustled, and is now a landmark.
    A cabbage has been rushed to full size. Nature has filed a polite complaint.
    One dose of fertiliser, and a cabbage has skipped the awkward years entirely.
    The cabbage is full grown and has already started sending vines out to look at real estate.`),
  cabbage: pool(`
    You have planted a giant cabbage. It is calm, round and clearly in it for the long run.
    A cabbage of unreasonable size has been set down. The herbivores are tearing up.
    A great leafy cabbage takes root. It will be nibbled, it will bounce back, and it will keep growing.
    You have grown a colossal cabbage. Salad has never been so large or so patient.`),
  brute: pool(`
    You have lowered a large box into the valley. It is already looking around for food.
    A brute descends. The locals reconsider their afternoon plans.
    You place a boxy hunter on the map. This is not a fair fight and was never meant to be.
    A square monster appears, courtesy of you. Everyone smaller has questions.`),
  darts: pool(`
    You have released three small triangles. They are exactly as threatening as they look, together.
    A pack of darts is set down. Individually, they are snacks. In threes, they are a plan.
    Three little triangles appear, huddled for courage.
    You make a pack of darts. The boxes will find out why.`),
  spawn: pool(`
    A new creature appears, fully formed and with no explanation to offer.
    You have made a creature. It looks at you, or possibly at a shrub.
    Somebody has been created. No parents, no childhood, straight into it.
    A newcomer drops in. The locals are not informed.
    Life, instantly. The older method took much longer.
    Out of thin air comes {target}, who has a lot of catching up to do.`),
  smite: pool(`
    The finger of judgment descends on {target}.
    You have smitten {target}. We will say they had it coming.
    Lightning finds {target} with unnatural accuracy.
    A god has taken a personal dislike to {target}.
    Zap. The file on {target} is closed.
    Without trial or warning, {target} receives the sky.`),
  meteor: pool(`
    You have ordered a meteor. Delivery is prompt.
    A god reaches for the big rock.
    Somebody up there is in a mood. Incoming.
    The sky darkens on request.
    You have chosen violence, in its astronomical form.
    A meteor, called by name. The valley had been having a nice day.`),
  paint: pool(`
    The land rearranges itself. Residents were not given notice.
    A god is landscaping.
    Geography has been revised. Maps are now wrong.
    The ground underfoot changes its mind.
    New terrain, installed overnight. The planning committee did not sit.
    You redecorate. The inhabitants must now live in it.`),
  setting: pool(`
    The laws of nature have been quietly amended.
    Somebody has adjusted a dial. Physics carries on as if nothing happened.
    A god fiddles with the rules mid-game.
    The universe has updated its terms and conditions.
    Conditions have changed, by decree.
    You turn a knob. Consequences to follow.`),
  clone: pool(`
    There are now two of {target}. Neither finds this remarkable.
    You have copied {target}, flaws included.
    A duplicate of {target} steps out, with the same opinions about shrubs.
    By popular demand of one, more {target}.
    Cloning complete. {target} is no longer a limited edition.
    The blueprint of {target} has been run off again.`),
  pair: pool(`
    You have arranged a marriage. Nobody asked {target}.
    A god plays matchmaker, with {target} as the project.
    An arranged union involving {target}. The chemistry is compulsory.
    Romance, by divine order. {target} complies.
    You introduce {target} to someone nice and leave no alternative.
    Selective breeding is under way, and {target} has been selected.`),
  protect: pool(`
    The immortality paperwork for {target} has been revised.
    You have taken a special interest in {target}. Others may feel this is unfair.
    A god reviews whether {target} is allowed to die.
    The rules of mortality have been changed for exactly one: {target}.
    Favouritism, concerning {target}, has been noted.
    The divine insurance policy on {target} has been updated.`),
  editGene: pool(`
    You have reached into {target} and turned something.
    A gene has been altered. {target} feels different and cannot say how.
    Some light editing of {target}, without consent.
    A god corrects a design decision in {target}.
    The blueprint of {target} now has handwriting on it.
    {target} has been improved, or at any rate changed.`),
  mutate: pool(`
    {target} has been scrambled. Results are pending.
    You give {target} a good genetic shake.
    A burst of mutation hits {target}, who was fine as they were.
    {target} is now slightly someone else.
    Random changes are applied to {target}, in the name of curiosity.
    The genes of {target} have been rearranged by an amateur.`),
  unknown: pool(`
    A mysterious force has intervened.
    Something godlike just happened. We are not sure what.
    You have meddled.
    The hand of a higher power is at work, fiddling.
    Divine interference has been detected.
    A god does something. The creatures pretend not to see.`),
};

/** A private stream per key, so lines are stable and the sim RNG is never touched. */
const stream = (key: string): RngHolder => ({ rngState: hashSeed(key) });
const choose = <T>(h: RngHolder, xs: readonly T[]): T => xs[Math.floor(rand(h) * xs.length)];
const has = <K extends string>(table: Record<K, unknown>, key: string | undefined): key is K =>
  key !== undefined && Object.prototype.hasOwnProperty.call(table, key);

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function duration(ticks: number): string {
  const days = ticks / 300;
  return days < 0.5 ? 'less than a day' : count(Math.round(days), 'day', 'days');
}

const speciesById = (world: World, id: number | null | undefined): Species | undefined =>
  world.species.find((s) => s.id === id);

/** Capitalises the start of every sentence, for fallbacks that open one. */
const sentenceCase = (s: string) => s.replace(/(^|[.!?] )([a-z])/g, (_, lead, c) => lead + c.toUpperCase());

const fill = (template: string, values: Record<string, string>) =>
  sentenceCase(template.replace(/\{(\w+)\}/g, (_, key) => values[key]));

function values(event: SimEvent, world: World): Record<string, string> {
  const species = speciesById(world, event.speciesId);
  const n = Number.isFinite(event.value) ? event.value : undefined;
  return {
    actor: event.actor || 'a local creature',
    target: event.target || 'one of the locals',
    species: event.species || species?.name || 'species in question',
    parent: speciesById(world, species?.parentId)?.name || 'previous lot',
    age: n === undefined ? 'an unrecorded length of time' : duration(n),
    n: n === undefined ? 'several' : String(n),
    kids: n === undefined ? 'several children' : count(n, 'child', 'children'),
    creatures: n === undefined ? 'a great many creatures' : count(n, 'creature', 'creatures'),
  };
}

/** The templates that suit an event, and the share of such events worth a line. */
function templates(event: SimEvent): [string[], number] {
  switch (event.kind) {
    case 'birth': return event.detail === 'titan' ? [TITAN_BIRTH, 1] : [BIRTH, 0.08];
    case 'death': {
      const cause = has(DEATHS, event.cause) ? event.cause : 'unknown';
      // Titans are rare: every death is remarked on.
      if (event.detail === 'grandfather-death') return [DEATH_GRANDFATHER, 1];
      if (event.detail === 'rival-kill') return [DEATHS.rival, 1];
      if (event.detail === 'titan') return [cause === 'old age' ? OLD_AGE_TITAN : DEATHS[cause], 1];
      return [DEATHS[cause], DEATH_KEEP[cause] ?? 1];
    }
    case 'kill':
      return event.detail === 'felled' ? [FELLED, 1] : event.detail === 'stomped' ? [STOMPED, 1]
        : event.detail === 'crushed' ? [CRUSHED, 0.5] : event.detail === 'guarded' ? [GUARDED, 0.4] : event.detail === 'cannon' ? [CANNONED, 1] : [KILL, 0.25];
    case 'share': return [SHARE, 0.25];
    case 'first-meal': return [FIRST_MEAL, 1];
    case 'first-kill': return [FIRST_KILL, 1];
    case 'first-sex': return [FIRST_SEX, 1];
    case 'speciation': return [SPECIATION, 1];
    case 'extinction': return [EXTINCTION, 1];
    case 'population': return [POPULATION, 1];
    case 'record':
      return [event.detail === 'oldest' ? RECORD_OLDEST
        : event.detail === 'deadliest' ? RECORD_DEADLIEST
        : event.detail === 'parent' ? RECORD_PARENT : RECORD_OTHER, 1];
    case 'disaster': return [DISASTER, 1];
    case 'goose': return [GOOSE, 1];
    case 'soup': return [SOUP, 1];
    case 'rain': return [RAIN, 1];
    case 'arrival': return [ARRIVAL[event.detail === 'brute' || event.detail === 'slab' || event.detail === 'titan' || event.detail === 'builders' || event.detail === 'magpies' || event.detail === 'hunters' || event.detail === 'rivals' ? event.detail : 'darts'], 1];
    case 'pack': return [PACK_FORMED, 1];
    case 'god': return [GOD[has(GOD, event.detail) ? event.detail : 'unknown'], 1];
    case 'guard': return [GUARD_HATCHED, 1];
    case 'vine': return [VINE_SPROUTED, 1];
    case 'patch': return [PATCH_FORMED, 1];
    case 'season': return [event.detail && Object.hasOwn(SEASONS, event.detail) ? SEASONS[event.detail] : SEASONS.spring, 1];
    case 'mother': return [event.detail === 'destroyed' ? MOTHER_DESTROYED : MOTHER_BORN, 1];
    case 'steal': return [event.detail === 'rivals' ? STEAL_RIVALS : event.detail === 'first' ? STEAL_FIRST : STEAL_AGAIN, 1];
    case 'build': return [event.detail === 'clean' ? JOB_CLEAN : event.detail === 'clean-done' ? CLEAN_DONE : event.detail === 'ticks' ? TITAN_TICKS : event.detail === 'droppings' ? MAGPIE_DROPPINGS : event.detail === 'duel' ? (event.value === 1 ? BUILD_DUEL_RIVAL : BUILD_DUEL_HOME) : event.detail === 'upgrade' ? BUILD_UPGRADE : event.detail === 'taken' ? BUILD_TAKEN : event.detail === 'defected' ? BUILD_DEFECTED : event.detail === 'rivals-gone' ? BUILD_RIVALS_GONE : event.detail === 'home-gone' ? BUILD_HOME_GONE : event.detail === 'capture' ? BUILD_CAPTURE : event.detail === 'awning' ? SHELTER_AWNING : event.detail === 'roof' ? SHELTER_ROOF : event.detail === 'maintain' ? JOB_MAINTAIN : event.detail === 'farm' ? JOB_FARM : event.detail === 'haul' ? JOB_HAUL : event.detail === 'grandfather' ? BUILD_GRANDFATHER : event.detail === 'seeds' ? BUILD_SEEDS : event.detail === 'handover' ? BUILD_HANDOVER : event.detail === 'monument' ? BUILD_MONUMENT : event.detail === 'funeral' ? BUILD_FUNERAL : event.detail === 'ready' ? BUILD_READY : event.detail === 'loaded' ? BUILD_LOADED : event.detail === 'orphaned' ? BUILD_ORPHANED : event.detail === 'toppled' ? BUILD_TOPPLED : BUILD_FIRST, 1];
  }
}

/** Returns a narrator line, or null if the event is not worth remarking on. */
export function narrate(event: SimEvent, world: World): string | null {
  const [lines, keep] = templates(event);
  const h = stream(`${world.seed}:${event.kind}:${event.id}`);
  if (rand(h) >= keep) return null;
  return fill(choose(h, lines), values(event, world));
}

const EPITAPHS: Record<DeathCause | 'unknown', string[]> = {
  starved: pool(`
    The cause was hunger, within sight of several perfectly good plants.
    They starved, having never quite cracked the business of lunch.
    An empty stomach did it.`),
  'old age': pool(`
    They died of old age, which around here counts as showing off.
    Old age got there before anything with teeth could.
    They simply wore out, a rare and enviable achievement.`),
  eaten: pool(`
    They were eaten, and by all accounts went down well.
    The cause of death was somebody else's appetite.
    They ended as a meal, contributing more than ever before.`),
  poisoned: pool(`
    Poison was the cause; the warning colour was ignored.
    They ate something that was, on reflection, not food.
    A toxic meal settled the matter.`),
  exposure: pool(`
    The weather killed them, slowly and without malice.
    They succumbed to a climate they were never built for.
    Exposure did it, in a place they could have simply left.`),
  smitten: pool(`
    They were smitten from above, with no right of appeal.
    A god struck them down, and you know which one.
    Divine lightning was the cause, and no explanation was offered.`),
  meteor: pool(`
    A meteor was the cause, and very nearly the headstone.
    They were struck by a rock from space, which is at least memorable.
    The sky fell, specifically on them.`),
  goose: pool(`
    A goose was responsible and has declined to comment.
    They were pecked to death by a visiting goose.
    The goose got them.`),
  pricked: pool(`
    A cabbage did it, with thorns, which seems unfair on a salad.
    They were pricked to death by an outer leaf.
    The cabbage fought back, and for once it won.`),
  fought: pool(`
    They fell in a fight over a fort, which was not even a very good fort.
    A builder from the other tribe did it, with a mallet, and a grievance.
    They died as they lived: arguing about blocks.`),
  mobbed: pool(`
    They were mobbed, by a crowd that could not have done it alone.
    A mob did it, one small bite at a time.
    They fell to teamwork, which they never had the pleasure of trying.`),
  rival: pool(`
    They were shot down in a duel with a rival titan.
    The other tribe's cannons did it, from a polite distance.
    They fell to a rival, in a quarrel about forts that nobody really won.`),
  unknown: pool(`
    The cause of death was not recorded.
    How it happened is anybody's guess.
    No witness has come forward.`),
};

export function obituary(a: Ancestor, world: World): string {
  const h = stream(`obituary:${world.seed}:${a.id}`);
  const alive = a.died === null && a.cause === null;
  const names = a.parents.map((id) => world.lineage[id]?.name).filter(Boolean);
  const v = {
    name: a.name,
    species: speciesById(world, a.speciesId)?.name || 'species nobody wrote down',
    age: duration((a.died ?? world.tick) - a.born),
    parents: names.join(' and '),
  };

  const family = a.parents.length === 0
    ? choose(h, pool(`
        No parents are on record; {name} simply turned up.
        They had no parents to disappoint.
        They came with no family, and no family has come forward.`))
    : names.length === 0
      ? choose(h, pool(`
          Their parents have since slipped out of the records.
          Who raised them, if anyone, is lost to history.
          The family tree above them has been pruned.`))
      : choose(h, pool(`
          They were the child of {parents}, who did what they could.
          They are descended from {parents}, and it showed.
          Born to {parents}, they never wrote home.`));

  if (alive) {
    const still = choose(h, pool(`
      {name} of the {species} is still alive after {age}, which makes this obituary premature.
      {name} of the {species}, {age} in, remains living and would rather you did not rush them.`));
    return `${fill(still, v)} ${fill(family, v)}`;
  }
  const life = choose(h, pool(`
    {name} of the {species} lived for {age}.
    {name}, a member of the {species}, managed {age}.
    The {species} mourns {name}, who lasted {age}.
    {name} of the {species} leaves us after {age}.`));
  const end = choose(h, EPITAPHS[has(EPITAPHS, a.cause ?? undefined) ? a.cause! : 'unknown']);
  return [life, end, family].map((s) => fill(s, v)).join(' ');
}

const stature = (g: Genome) => (g.size < 0.9 ? 'small' : g.size > 1.5 ? 'large' : 'middling');
const diet = (g: Genome) => (g.diet < 0.33 ? 'herbivore' : g.diet > 0.66 ? 'carnivore' : 'omnivore');

export function speciesBlurb(s: Species, world: World): string {
  const h = stream(`species:${world.seed}:${s.id}`);
  const g = s.founder;
  const habits = {
    herbivore: ['It grazes, and regards anything that fights back as poor value.', 'It eats plants, slowly and with enormous concentration.'],
    omnivore: ['It will eat a leaf or a neighbour, depending on which is closer.', 'It has no principles at mealtimes.'],
    carnivore: ['It prefers food that was recently walking about.', 'It views the other residents as a sort of mobile pantry.'],
  }[diet(g)];
  const home = g.thermal < -0.33 ? 'It favours the cold and complains in the warm.'
    : g.thermal > 0.33 ? 'It thrives in the heat and sulks anywhere cooler.'
    : 'It prefers mild weather and no surprises.';
  const swamp = g.toxinResist > 0.5 ? ' Its stomach tolerates swamp food that would finish off most visitors.' : '';
  const breeding = g.sexuality > 0.5
    ? `It needs a mate to reproduce, and is ${g.choosiness > 0.5 ? 'extremely particular' : 'not at all fussy'} about which.`
    : 'It reproduces by splitting, which saves a great deal of small talk.';
  const parent = speciesById(world, s.parentId);
  const origin = parent ? ` It branched off from the ${parent.name}.` : '';

  let fate: string;
  if (s.extinctTick !== null) {
    fate = `Now extinct, after ${duration(s.extinctTick - s.bornTick)} and ${count(s.totalBorn, 'individual', 'individuals')} in total.`;
  } else {
    fate = `Currently ${count(s.count, 'living member', 'living members')}, from a peak of ${s.peakCount}.`;
  }
  if (s.form === 'brute') {
    return `The ${s.name} is a boxy brute that eats anything smaller than itself, and very little can hurt it. `
      + `Only three small darts biting together will do the job. ${fate}`;
  }
  if (s.form === 'titan') {
    return `The ${s.name} is a titan: a vast, slow and peaceful grazer that favours giant cabbages. `
      + `Only a big mob biting together can hurt it, and it will stomp any brute that comes near. `
      + `With a builders' fort on its back it grows cannons, and if it falls the fort falls with it. ${fate}`;
  }
  if (s.form === 'builder') {
    return `The ${s.name} is a tiny round builder in a yellow hard hat. It carries wood and stone to a fort, one block at a time, and holds unscheduled tea breaks. `
      + `Inside a fort's shelter it hardly feels a bite, and it is lost without a titan to carry the fort about. ${fate}`;
  }
  if (s.form === 'guard') {
    return `The ${s.name} is a cabbage guard: a tiny armoured bug with a green helmet and a small spear. It hatches from big cabbages, lives on one, and bites any herbivore that overgrazes it. `
      + `The bigger the cabbage, the harder it bites. It leaves titans, builders and magpies alone, and it fades away if its cabbage is eaten. ${fate}`;
  }
  if (s.form === 'magpie') {
    return `The ${s.name} is a small blue-black magpie with a white belly, a long tail and an orange beak. It never bites. `
      + `It lifts blocks from loose piles and from forts left on the ground, and hoards them in a nest, where the builders sooner or later come looking. ${fate}`;
  }
  if (s.form === 'dart') {
    return `The ${s.name} is a tiny triangle, alone a snack, in a group of three the one thing a brute fears. `
      + `It runs, regroups, then charges together. ${fate}`;
  }
  return `The ${s.name} is a ${stature(g)} ${diet(g)}. ${choose(h, habits)} ${home}${swamp} ${breeding}${origin} ${fate}`;
}
