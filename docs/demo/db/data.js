/* ============================================================================
 * Family Tree — Sample Fictional Demo Database
 *
 * 100% fictional data kept inside /docs/demo/db so screenshots and previews
 * can be regenerated anytime without touching personal data.
 *
 * Preview locally with:
 *     python3 server.py --db docs/demo/db --open
 * ============================================================================ */

const FAMILY_DB = {
    imageDir: "",
    useImages: false,

    branches: [
        { rootId: "arthurcarter", label: "Carter Branch" },
        { rootId: "georgebennett", label: "Bennett Branch" },
        { rootId: "unknown_okafor", label: "Okafor Branch" }
    ],

    primaryParents: {
        danielcarter: "robertcarter",
        thomasbennett: "georgebennett"
    },

    people: [
        // ----------------------------------------------------------------
        // Carter Branch (16 units)
        // ----------------------------------------------------------------
        {
            id: "arthurcarter",
            name: "Arthur Carter",
            nickname: "Artie",
            kids: ["robertcarter", "claracarter", "samuelcarter"],
            life: "Expired.1982",
            late: true,
            spouse: {
                id: "margaretcarter",
                name: "Margaret Carter",
                nickname: "Maggie",
                life: "Expired.1989",
                late: true
            }
        },
        {
            id: "robertcarter",
            name: "Robert Carter",
            nickname: "Bob",
            parent: "arthurcarter",
            kids: ["danielcarter", "sophiacarter", "liamcarter"],
            life: "Retired",
            spouse: {
                id: "elenaalvarez",
                name: "Elena Alvarez"
            }
        },
        {
            id: "danielcarter",
            name: "Daniel Carter",
            nickname: "Dan",
            parent: "robertcarter",
            kids: ["noahcarter", "zoecarter", "ethancarter"],
            life: "Architect",
            spouse: {
                id: "mayaokafor",
                name: "Maya Okafor",
                nickname: "May",
                parent: "davidokafor",
                life: "Surgeon"
            }
        },
        {
            id: "noahcarter",
            name: "Noah Carter",
            parent: "danielcarter",
            kids: ["leocarter"],
            life: "Engineer",
            spouse: {
                id: "irissato",
                name: "Iris Sato",
                life: "Designer"
            }
        },
        {
            id: "leocarter",
            name: "Leo Carter",
            parent: "noahcarter",
            life: "Student"
        },
        {
            id: "zoecarter",
            name: "Zoe Carter",
            nickname: "Zo",
            gender: "Female",
            parent: "danielcarter",
            life: "Biologist"
        },
        {
            id: "ethancarter",
            name: "Ethan Carter",
            parent: "danielcarter",
            life: "Student"
        },
        {
            id: "sophiacarter",
            name: "Sophia Carter",
            nickname: "Soph",
            gender: "Female",
            parent: "robertcarter",
            life: "Chef"
        },
        {
            id: "liamcarter",
            name: "Liam Carter",
            nickname: "Lee",
            parent: "robertcarter",
            kids: ["avacarter", "mateocarter"],
            life: "Teacher",
            spouse: {
                id: "hannahkim",
                name: "Hannah Kim"
            }
        },
        {
            id: "avacarter",
            name: "Ava Carter",
            gender: "Female",
            parent: "liamcarter",
            life: "Student"
        },
        {
            id: "mateocarter",
            name: "Mateo Carter",
            parent: "liamcarter",
            life: "Student"
        },
        {
            id: "samuelcarter",
            name: "Samuel Carter",
            nickname: "Sam",
            parent: "arthurcarter",
            kids: ["lucascarter", "chloecarter"],
            life: "Professor",
            spouse: {
                id: "nadiahassan",
                name: "Nadia Hassan"
            }
        },
        {
            id: "lucascarter",
            name: "Lucas Carter",
            nickname: "Luke",
            parent: "samuelcarter",
            kids: ["olivercarter", "islacarter"],
            life: "Journalist",
            spouse: {
                id: "sofialindqvist",
                name: "Sofia Lindqvist"
            }
        },
        {
            id: "olivercarter",
            name: "Oliver Carter",
            parent: "lucascarter"
        },
        {
            id: "islacarter",
            name: "Isla Carter",
            gender: "Female",
            parent: "lucascarter"
        },
        {
            id: "chloecarter",
            name: "Chloe Carter",
            nickname: "Clo",
            gender: "Female",
            parent: "samuelcarter",
            life: "Musician"
        },

        // ----------------------------------------------------------------
        // Bennett Branch (12 units)
        // ----------------------------------------------------------------
        {
            id: "georgebennett",
            name: "George Bennett",
            kids: ["thomasbennett", "marthabennett"],
            life: "Expired.1976",
            late: true,
            spouse: {
                id: "ruthbennett",
                name: "Ruth Bennett",
                life: "Expired.1984",
                late: true
            }
        },
        {
            id: "thomasbennett",
            name: "Thomas Bennett",
            nickname: "Tom",
            parent: "georgebennett",
            kids: ["gracebennett", "owenbennett"],
            life: "Retired",
            spouse: {
                id: "claracarter",
                name: "Clara Carter",
                parent: "arthurcarter",
                life: "Expired.2018",
                late: true
            }
        },
        {
            id: "jonasweber",
            name: "Jonas Weber",
            kids: ["felixweber", "freyaweber"],
            spouse: {
                id: "gracebennett",
                name: "Grace Bennett",
                nickname: "Gracie",
                parent: "thomasbennett",
                life: "Botanist"
            }
        },
        {
            id: "felixweber",
            name: "Felix Weber",
            parent: "jonasweber"
        },
        {
            id: "freyaweber",
            name: "Freya Weber",
            gender: "Female",
            parent: "jonasweber"
        },
        {
            id: "owenbennett",
            name: "Owen Bennett",
            nickname: "Owie",
            parent: "thomasbennett",
            kids: ["calebbennett", "rubybennett", "tessabennett"],
            life: "Pilot",
            spouse: {
                id: "ninabrooks",
                name: "Nina Brooks"
            }
        },
        {
            id: "calebbennett",
            name: "Caleb Bennett",
            parent: "owenbennett"
        },
        {
            id: "rubybennett",
            name: "Ruby Bennett",
            gender: "Female",
            parent: "owenbennett"
        },
        {
            id: "tessabennett",
            name: "Tessa Bennett",
            gender: "Female",
            parent: "owenbennett"
        },
        {
            id: "henrymorales",
            name: "Henry Morales",
            kids: ["victormorales", "rosamorales"],
            spouse: {
                id: "marthabennett",
                name: "Martha Bennett",
                parent: "georgebennett",
                life: "Retired"
            }
        },
        {
            id: "victormorales",
            name: "Victor Morales",
            parent: "henrymorales",
            life: "Composer"
        },
        {
            id: "rosamorales",
            name: "Rosa Morales",
            gender: "Female",
            parent: "henrymorales",
            life: "Pharmacist"
        },

        // ----------------------------------------------------------------
        // Okafor Branch — virtual unnamed root infers "Okafor Branch"
        // ----------------------------------------------------------------
        {
            id: "unknown_okafor",
            name: "Unknown",
            kids: ["davidokafor", "beatriceokafor"],
            spouse: {
                id: "unknown_mother_okafor",
                name: "Unknown"
            }
        },
        {
            id: "davidokafor",
            name: "David Okafor",
            parent: "unknown_okafor",
            kids: ["mayaokafor", "marcusokafor"],
            life: "Retired",
            spouse: {
                id: "amaraokafor",
                name: "Amara Okafor",
                life: "Expired.2021",
                late: true
            }
        },
        {
            id: "marcusokafor",
            name: "Marcus Okafor",
            nickname: "Marc",
            parent: "davidokafor",
            kids: ["micahokafor", "naomiokafor"],
            life: "Historian",
            spouse: {
                id: "rachelfoster",
                name: "Rachel Foster"
            }
        },
        {
            id: "micahokafor",
            name: "Micah Okafor",
            parent: "marcusokafor"
        },
        {
            id: "naomiokafor",
            name: "Naomi Okafor",
            gender: "Female",
            parent: "marcusokafor"
        },
        {
            id: "kennethpark",
            name: "Kenneth Park",
            kids: ["jordanpark", "audreypark"],
            spouse: {
                id: "beatriceokafor",
                name: "Beatrice Okafor",
                nickname: "Bea",
                parent: "unknown_okafor",
                life: "Editor"
            }
        },
        {
            id: "jordanpark",
            name: "Jordan Park",
            parent: "kennethpark",
            life: "Economist"
        },
        {
            id: "audreypark",
            name: "Audrey Park",
            gender: "Female",
            parent: "kennethpark",
            life: "Astronomer"
        }
    ]
};
