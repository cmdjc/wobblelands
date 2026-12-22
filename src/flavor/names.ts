import { hashSeed, pick, rand, type RngHolder } from '../core/rng';

const words = (s: string) => s.trim().split(/\s*,\s*/);

const FIRST = words(`
Gary, Brenda, Keith, Doreen, Nigel, Pamela, Clive, Maureen, Trevor, Sheila, Barry, Janet,
Derek, Sandra, Colin, Beverly, Graham, Carol, Roger, Denise, Kevin, Tracey, Malcolm, Linda,
Neville, Yvonne, Norman, Glenda, Stuart, Hazel, Dennis, Marjorie, Howard, Edith, Gordon, Agnes,
Leslie, Mildred, Vernon, Phyllis, Clifford, Muriel, Eustace, Gladys, Herbert, Ethel, Wilbur, Ursula,
Ronald, Bernice, Lionel, Winifred, Percy, Dolores, Cuthbert, Nora, Alan, Susan, Martin, Debra,
Philip, Wendy, Raymond, Gillian, Frank, Joyce, Harold, Irene, Walter, Vera, Bernard, Olive,
Cedric, Mabel, Ivor, Enid, Rodney, Lorraine, Duncan, Patricia, Gerald, Rosemary, Maurice, Daphne,
Humphrey, Petunia, Ambrose, Cressida, Horace, Ottoline, Basil, Tabitha, Rupert, Imelda, Oswald, Philippa,
Desmond, Magda, Fergus, Ingrid, Quentin, Bettina, Lucan, Thea, Osric, Wanda, Hamish, Nadia,
Pavel, Anouk, Tobias, Ines, Kofi, Amara, Hiro, Yuki, Ravi, Priya, Mateo, Lucia,
Sven, Astrid, Omar, Leila, Chidi, Ngozi, Bogdan, Zofia, Emeka, Saoirse, Dmitri, Paloma,
Arthur, Beryl, Clement, Dot, Ernest, Fern, Gus, Hattie, Ike, June, Kenneth, Lettie,
Monty, Nell, Otis, Pearl, Reg, Stella, Ted, Una, Vince, Winnie, Alf, Bea,
Crispin, Delia, Edgar, Flora, Gilbert, Honor, Ignatius, Juniper, Lemuel, Myrtle, Barnaby, Prudence,
Sebastian, Hildegard, Ferdinand, Clementine, Archibald, Millicent, Thaddeus, Rowena, Algernon, Lavinia, Mortimer, Blanche,
Adrian, Agatha, Alistair, Amelia, Angus, Annette, Aubrey, Audrey, Baxter, Belinda, Benedict, Bethany,
Boris, Bridget, Bruce, Bryony, Cecil, Celia, Chester, Cheryl, Conrad, Constance, Cornelius, Cynthia,
Cyril, Daisy, Damian, Deirdre, Douglas, Dorothy, Dudley, Dulcie, Edmund, Eileen, Elliot, Elspeth,
Emmett, Esme, Felix, Felicity, Fletcher, Frances, Gareth, Gemma, Geoffrey, Georgina, Godfrey, Greta,
Gregory, Gwendolyn, Hector, Harriet, Hubert, Heather, Hugo, Ida, Isidore, Ivy, Jasper, Jemima,
Jerome, Jocelyn, Julian, Judith, Kermit, Kirsty, Lance, Lenora, Leopold, Lilian, Lloyd, Lois,
Ludo, Lydia, Magnus, Mavis, Marvin, Meredith, Melvin, Mirabel, Milo, Moira, Murray, Nerys,
Nestor, Nigella, Noel, Octavia, Orson, Odette, Otto, Peggy, Peregrine, Penelope, Piers, Polly,
Quincy, Queenie, Ralph, Ramona, Rex, Rhoda, Rolf, Rosalind, Rufus, Ruth, Seymour, Selma,
Sidney, Sybil, Silas, Tamsin, Stanley, Thelma, Terrence, Tilda, Timothy, Trudy, Ulric, Ulla,
Valentine, Velma, Victor, Verity, Wallace, Wilhelmina, Warren, Willa, Wilfred, Xanthe, Yorick, Yolanda,
Zachary, Zelda, Aled, Aoife, Bartholomew, Bronwen, Casimir, Carys, Dai, Dagmar, Eamon, Eluned,
Fabian, Fenella, Giles, Gudrun, Hollis, Hepzibah, Ianto, Isolde, Joaquin, Jun, Kamal, Kaia,
Lars, Liesel, Marek, Mei, Nico, Noor, Obi, Oksana, Paco, Pia, Rashid, Rana,
Stellan, Sunita, Tariq, Tove, Uchenna, Umeko, Vasile, Vesna, Wim, Wren, Yusuf, Zuri`);

const EPITHET = words(`
the Damp, the Unwise, the Adequate, the Sticky, the Hopeful, the Lesser, the Round, the Peckish,
the Confused, the Unbothered, the Loud, the Regrettable, the Punctual, the Moist, the Brave-ish,
the Second Best, the Itchy, the Overconfident, the Quiet, the Lumpy, the Persistent, the Late,
the Squinting, the Well-Meaning, the Crunchy, the Unready, the Modest, the Wobbly, the Suspicious,
the Mildly Great, the Tired, the Enormous (Allegedly), the Beige, the Curious, the Flammable,
the Uninvited, the Gullible, the Sideways, the Thorough, the Forgettable`);

const SUFFIX = ['II', 'III', 'IV', 'Jr', 'Sr', 'Esq'];

const ADJECTIVE = words(`
Lesser, Greater, Common, Damp, Spotted, Anxious, Northern, Southern, Bashful, Nocturnal,
Bog, Dune, Frost, Meadow, Thicket, Lumpy, Horned, Speckled, Smug, Sullen,
Hairy, Bald, Crested, Fat-Bottomed, Wandering, Dubious, Gentle, Irritable, Mottled, Pygmy,
Giant, Velvet, Warty, Shy, Boisterous, Drab, Glossy, Ruffled, Squat, Lanky,
Googly-Eyed, Nervous, Reluctant, Hopping, Burrowing, Mumbling, Pompous, Soggy, Brisk, Melancholy,
Ambling, Greasy, Fretful, Stout, Three-Quarter, Uncertain, Grumbling, Yawning, Fuzzy, Plain`);

const NOUN = words(`
Wobbler, Snuffler, Blorp, Nibbler, Waddler, Puddlegut, Grubnose, Flapjaw, Mudlark, Skitterer,
Honker, Lurker, Gnasher, Dumpling, Shufflebum, Bibbler, Crumbsnatcher, Moss-Licker, Trundler, Squeaker,
Pudding, Gawper, Bumbler, Scuttler, Gulper, Peeper, Slurper, Hummock, Noodler, Ploddle,
Snoot, Wibbet, Munter, Fidget, Grommet, Sniffler, Toad-ish, Boggart, Pebblenose, Kerfuffle,
Muncher, Dawdler, Flumph, Niblet, Oozel, Potterer, Quibbler, Rummager, Tumbler, Burbler`);

const GENUS = words(`
Wobblus, Blobus, Snuffelia, Nibblodon, Waddlopsis, Blorpus, Gnashia, Mudlarkus, Trundlops, Squeakella,
Dumplinga, Gawpus, Flapjavia, Grubnasus, Skitterix, Honkera, Lurkodes, Puddlia, Scutellus, Burbleon,
Fidgetus, Oozella, Pottererix, Munchodon, Sniffia, Ploddus, Wibbetia, Hummockus, Dawdlia, Quibblex`);

const EPITHETON = words(`
dampus, vulgaris, confusus, rotundus, nervosus, minimus, maximus, soggius, hesitans, mildus,
suspectus, lumpii, borealis, australis, paludis, arenae, frigidus, mordax, pacificus, obliviosus,
ineptus, adequatus, crumbivorus, tardus, pompatus, vexatus, hirsutus, glaber, unfortunatus, sidewaysi,
garyi, brendae, perplexus, somnolens, clamosus, timidus, edibilis, regrettus, optimisticus, beigeus`);

/** A private stream per (seed, id, purpose); the sim RNG is never touched. */
const stream = (key: string): RngHolder => ({ rngState: hashSeed(key) });

/** Deterministic: same (seed, id) gives the same name. Never touches the sim RNG. */
export function creatureName(seed: string, id: number): string {
  const h = stream(`creature:${seed}:${id}`);
  const first = pick(h, FIRST);
  const r = rand(h);
  if (r < 0.28) return `${first} ${pick(h, EPITHET)}`;
  if (r < 0.52) return `${first} ${pick(h, SUFFIX)}`;
  return first;
}

export function speciesName(seed: string, id: number): { name: string; latin: string } {
  const h = stream(`species:${seed}:${id}`);
  return { name: `${pick(h, ADJECTIVE)} ${pick(h, NOUN)}`, latin: `${pick(h, GENUS)} ${pick(h, EPITHETON)}` };
}

/** Forty deadpan names for the giants. */
export const TITAN_NAMES = words(`
Old Mossback, Gregory the Large, Brenda, Lord Wobbleton, Sir Stomps-a-Lot, Dorothy, The Honourable Hill, Big Keith,
Duchess Plod, Mountain Dave, Margaret the Immovable, Colin (Enormous), Lady Lumbering, Reginald Underfoot, Gentle Gerald, Hilda the Hill,
Baron von Boulder, Maureen of the Meadows, Brian the Tectonic, Sir Reginald Slow, Doris the Vast, Admiral Amble, Gordon the Grand, Bernard Boulderback,
Pamela Pondercrush, Professor Plod, Nigel the Considerable, Lady Moss-a-Lot, Terence the Tall-ish, Baroness Bulk, Mr Thump, Edna Earthshaker,
Captain Clump, Sheila the Substantial, Humphrey Heavyfoot, Granny Granite, Cuthbert the Colossal, Deirdre the Dependable, Percival Plodsworth, Wilfred the Wide`);

/** Twenty deadpan names for the rival tribe's titans. */
export const RIVAL_NAMES = words(`
Barnaby the Unbothered, Lady Imogen Overshadow, Gareth of the Other Side, Mr Pemberton-Stomp, Dame Prudence Plodmore,
Sir Reginald the Second, Humbert the Adequate, Baroness Ennui, Cecil the Neighbourly, Philippa Pavingstone,
Lord Hector Heavy-Handed, Mildred the Unavoidable, Rupert of Elsewhere, Duchess Dolores Dull, Montague the Moderately Menacing,
Agatha Underpass, Lionel the Lateral, Sir Cuthbert Rivalry, Mrs Winifred Wideload, Ignatius the Impartial`);

/** Deterministic: same (seed, id) gives the same rival titan name. */
export function rivalName(seed: string, id: number): string {
  return pick(stream(`rival:${seed}:${id}`), RIVAL_NAMES);
}

/** Deterministic: same (seed, id) gives the same titan name. */
export function titanName(seed: string, id: number): string {
  return pick(stream(`titan:${seed}:${id}`), TITAN_NAMES);
}
