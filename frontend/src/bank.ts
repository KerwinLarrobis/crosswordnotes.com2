export const bank: Record<string, string> = Object.fromEntries(
  `idea|A thought worth pursuing
near|Close by
test|Exam at school
into|Toward the inside of
deep|Far below the surface
east|Direction of sunrise
optimal|Best under the circumstances
article|Piece in a magazine
ends|Comes to a close
lies|Tells a falsehood
cage|Enclosure with bars
less|A smaller amount
main|Principal in importance
gravitation|Mutual attraction between masses
art|Creative work in a gallery
day|A full turn of our planet|Twenty-four hours
page|One side of a book leaf|A browser loads one
waves|Ripples rolling toward shore|Greets from across the street, perhaps
acid|A proton donor in chemistry|Substance that turns blue litmus pink
red|Color of a ripe cherry|Stoplight hue
war|Armed conflict between nations
pace|Speed of a runner
david|Michelangelo’s marble giant
aged|Matured, like a fine cheese
yes|An affirmative reply
cat|Pet that purrs|A tabby, for example
dog|Pet that barks|A beagle, say
apple|Fruit in a cider press|A Granny Smith, perhaps
venus|Second planet from the sun
earth|Our home planet
mars|Planet with two moons named for fear and panic
jupiter|Largest planet in our solar system
saturn|Planet encircled by prominent icy rings
uranus|Seventh planet from the sun
neptune|Outermost of the eight planets
sun|The star at the center of our solar system
moon|Our planet’s natural satellite
orbit|Path of a satellite
star|Glowing sphere powered by fusion
comet|Icy visitor with a tail
galaxy|A vast system of stars, dust and gas
gravity|Attraction between masses
planet|World circling a star
asteroid|Rocky body in a belt beyond the fourth planet
eclipse|Celestial event that can darken midday skies
meteor|Streak of light from incoming space debris
telescope|Instrument for viewing distant objects
crater|Bowl-shaped scar left by an impact
light|What a prism splits into colors
red blood cell|Oxygen carrier in a vein
new york|State home to Albany
machine learning|Field in which algorithms improve from examples
priority queue|Collection that serves items by rank
queue|First-in, first-out structure
stack|Last-in, first-out structure
array|Indexed collection of elements
tree|Hierarchical structure with a root
graph|Network of vertices and edges
node|One vertex in a network
edge|Connection between two vertices
heap|Ordered tree often used for ranked retrieval
list|Ordered sequence of items
hash|Digest produced from input data
binary|Using just two digits
algorithm|Step-by-step procedure for solving a problem
loop|Code that repeats
function|Callable block of code
variable|Named storage for a value
memory|Space for data in use
cache|Fast store for frequently used data
cpu|Computer’s instruction processor, for short
ram|Volatile working storage, briefly
ai|Field of intelligent systems, for short
dna|Genetic material, for short
rna|Messenger molecule, for short
cell|Basic structural unit of life
nucleus|Organelle containing most genetic material in a eukaryote
membrane|Selective boundary around a cell
mitosis|Division of a nucleus into two genetically identical nuclei
osmosis|Movement of water through a selective barrier
diffusion|Net movement down a concentration gradient
protein|Chain of amino acids folded into shape
enzyme|Biological catalyst
gene|Unit of heredity
tissue|Group of cells with a shared function
organ|Body part composed of multiple tissues
heart|Muscular pump in the chest
lung|Breathing organ
brain|Control center inside the skull
liver|Organ that produces bile
kidney|Organ that filters waste into urine
bone|Part of the skeleton
muscle|Tissue that contracts
atom|Smallest unit retaining an element’s identity
proton|Positively charged particle in an atomic center
neutron|Uncharged particle in an atomic center
electron|Negatively charged subatomic particle
ion|Electrically charged atom or molecule
oxygen|Gas essential to aerobic respiration
carbon|Element in both diamond and graphite
nitrogen|Most abundant gas in our atmosphere
hydrogen|Lightest element
water|Liquid that freezes at zero degrees Celsius
ice|Frozen water
rain|Drops falling from clouds
snow|Precipitation in flakes
cloud|Mass of tiny droplets in the sky
river|Flowing body with a mouth
ocean|Vast body of salt water
lake|Inland body of water
forest|Land thick with trees
desert|Region with very little precipitation
leaf|Flat green part of a plant
root|Plant part that absorbs moisture underground
stem|Support for a flower
seed|A future plant in a coat
flower|Bloom that attracts pollinators
photosynthesis|Process that converts light energy into chemical energy
chlorophyll|Green pigment that absorbs sunlight
glucose|Simple sugar used for energy
energy|Capacity to do work
force|A push or a pull
mass|Measure of inertia
speed|Distance traveled per unit time
velocity|Rate of change of position with direction
friction|Resistance between sliding surfaces
inertia|Resistance to a change in motion
heat|Energy transferred because of a temperature difference
sound|Vibration heard by the ear
wave|Traveling disturbance
hola|Hello, in Spanish
tea|Drink brewed from leaves|Eat, scrambled
eat|Have a meal|Tea, stirred
pen|Writing tool with a nib
book|Volume on a shelf
ink|Liquid used in printing
paper|Material made from pulp
pencil|Writing tool with a graphite core
library|Place to borrow books
school|Place for lessons
teacher|Person leading a class
student|One enrolled in a course
blue|Color of a clear midday sky
green|Color between yellow and blue
yellow|Color of a ripe lemon
orange|Citrus fruit with a thick peel
banana|Curved fruit sold in bunches
pear|Fruit with a narrow neck
grape|Fruit pressed for wine
peach|Fuzzy stone fruit
cherry|Small stone fruit often paired on a stem
bird|Animal with feathers
fish|Aquatic vertebrate with gills
horse|Animal ridden by a jockey
mouse|Small rodent with a long tail
rabbit|Long-eared hopper
lion|Big cat with a mane
tiger|Striped big cat
bear|Honey-loving mammal
wolf|Wild canine that howls
fox|Bushy-tailed canine
bat|Flying mammal
owl|Bird known for its hoot
bee|Pollinator that makes honey
ant|Insect in a colony
shark|Cartilaginous ocean predator
whale|Marine mammal with a blowhole
dolphin|Marine mammal known for echolocation`
    .split('\n')
    .map((line) => {
      const [k, ...v] = line.split('|')
      return [k, v.join('|')]
    }),
)
export const senses: Record<string, string[][]> = {
  beaver: [
    ['mammal|animal|wildlife|rodent|river|dam', 'Flat-tailed rodent that builds dams'],
    ['oregon|portland', 'Nickname for an Oregonian'],
  ],
  entropy: [
    ['physics|thermo|photon|energy|heat', 'Thermodynamic measure of energy dispersal'],
    ['information|probability|encoding', 'Measure of uncertainty in an information source'],
  ],
  bass: [
    ['fish|lake|fishing', 'Freshwater game fish'],
    ['music|instrument|guitar', 'Low register in music'],
  ],
  cell: [
    ['sheet|excel|spreadsheet', 'Intersection of a row and a column'],
    ['prison|jail', 'Room for a prisoner'],
    ['biology|tissue', 'Basic structural unit of life'],
  ],
  compiler: [
    [
      'computer|code|algorithm|python|java|variable',
      'Program that translates source code into another form',
    ],
  ],
  mercury: [
    ['planet|venus|astronomy|mars', 'Planet closest to the sun'],
    ['metal|chemistry|element', 'Liquid metal in old thermometers'],
  ],
  apple: [
    ['technology|company|computing', 'Company behind the iPhone'],
    ['fruit|pear|banana|cat|food', 'Fruit in a cider press'],
  ],
  python: [
    ['snake|animal|biology|cobra|reptile|venom', 'Large nonvenomous constrictor'],
    ['code|comput|program|java', 'Programming language named for a comedy troupe'],
  ],
  java: [
    ['coffee|drink', 'Coffee, informally'],
    ['island|geography', 'Island home to Jakarta'],
    ['code|comput|program|python', 'Programming language that runs on the JVM'],
  ],
  bank: [
    ['finance|money|econom', 'Institution that takes deposits'],
    ['water|river|geography', 'Land beside a stream'],
  ],
}
