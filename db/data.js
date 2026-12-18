/* ============================================================================
 * Family Tree — Pure Database (no runtime logic)
 *
 * - branches: display order & labels for ancestral roots
 * - primaryParents: which parent anchors a couple when both spouses connect
 * - people: couples/individuals grouped by branch in birth order
 *
 * Derived fields (gender defaults, calling, fallback color, image path,
 * "Expired" life suffix, validation) are computed by scripts/graph.js.
 * ============================================================================ */

const FAMILY_DB = {
    imageDir: "db/images",

    branches: [
        { rootId: "gopalmajhi", label: "Biswas Branch" },
        { rootId: "binodbihari", label: "Mondal Branch" },
        { rootId: "balarammitra", label: "Mitra Branch" },
        { rootId: "samarendu", label: "Roy Branch" },
        { rootId: "satish", label: "Bose Branch" },
        { rootId: "priyagrandfather", label: "Debnath Branch" }
    ],

    primaryParents: {
        amulya: "kunjabihari",
        nikhil: "harinanda",
        arindam: "nikhil",
        bhupal: "satish"
    },

    people: [
        // ----------------------------------------------------------------
        // Biswas Branch (53 units)
        // ----------------------------------------------------------------
        {
            id: "gopalmajhi",
            name: "Gopal Majhi",
            kids: ["chandramohan"],
            late: true
        },
        {
            id: "chandramohan",
            name: "Chandra Mohan Biswas",
            parent: "gopalmajhi",
            kids: ["harinanda", "kalipadabiswas", "pagaldasi", "deben", "harishchandra"],
            late: true
        },
        {
            id: "harinanda",
            name: "Harinanda Biswas",
            parent: "chandramohan",
            kids: ["sunil", "nikhil", "swarna", "tara", "akhil", "uttam", "goutam"],
            late: true,
            spouse: {
                id: "sushila",
                name: "Sushila Biswas",
                life: "Expired.2019",
                late: true
            }
        },
        {
            id: "sunil",
            name: "Sunil Biswas",
            parent: "harinanda",
            kids: ["sandeep", "surabhi"],
            life: "Retired",
            spouse: {
                id: "manoroma",
                name: "Manoroma Biswas"
            }
        },
        {
            id: "sandeep",
            name: "Sandeep Biswas",
            nickname: "Apu",
            parent: "sunil",
            kids: ["srihan"],
            spouse: {
                id: "paromita",
                name: "Paromita Mondal Biswas",
                nickname: "Guria"
            }
        },
        {
            id: "srihan",
            name: "Srihan Biswas",
            parent: "sandeep"
        },
        {
            id: "prasenjitbiswas",
            name: "Prasenjit Biswas",
            kids: ["samriddha"],
            spouse: {
                id: "surabhi",
                name: "Surabhi Biswas",
                parent: "sunil"
            }
        },
        {
            id: "samriddha",
            name: "Samriddha Biswas",
            gender: "Female",
            parent: "surabhi"
        },
        {
            id: "nikhil",
            name: "Nikhil Biswas",
            parent: "harinanda",
            kids: ["arindam", "sreelekha"],
            life: "Retired",
            spouse: {
                id: "ratna",
                name: "Ratna Biswas",
                parent: "amulya"
            }
        },
        {
            id: "arindam",
            name: "Arindam Biswas",
            nickname: "Raju",
            parent: "nikhil",
            kids: ["advik"],
            spouse: {
                id: "anamika",
                name: "Anamika Biswas",
                nickname: "Moon",
                parent: "bhupal"
            }
        },
        {
            id: "advik",
            name: "Advik Biswas",
            nickname: "Abhi, Neel",
            parent: "arindam"
        },
        {
            id: "sreelekha",
            name: "Sreelekha Biswas",
            nickname: "Neha",
            gender: "Female",
            parent: "nikhil"
        },
        {
            id: "gouranga",
            name: "Gouranga Sarkar",
            kids: ["mona", "sujata"],
            spouse: {
                id: "swarna",
                name: "Swarna Sarkar",
                parent: "harinanda"
            }
        },
        {
            id: "mona",
            name: "Sajal Sarkar",
            nickname: "Mona",
            parent: "gouranga",
            late: true
        },
        {
            id: "sandeepsharma",
            name: "Sandeep Deb Sharma",
            nickname: "Raja",
            kids: ["shan", "smriti"],
            spouse: {
                id: "sujata",
                name: "Sujata Deb Sharma",
                parent: "gouranga"
            }
        },
        {
            id: "shan",
            name: "Shan Deb Sharma",
            parent: "sujata"
        },
        {
            id: "smriti",
            name: "Smriti Deb Sharma",
            gender: "Female",
            parent: "sujata"
        },
        {
            id: "nidhir",
            name: "Nidhir Mondal",
            kids: ["rina"],
            spouse: {
                id: "tara",
                name: "Tara Mondal",
                parent: "harinanda"
            }
        },
        {
            id: "rana",
            name: "Rana Das",
            kids: ["rinagirl"],
            spouse: {
                id: "rina",
                name: "Rina Das",
                nickname: "Nipa",
                parent: "nidhir"
            }
        },
        {
            id: "rinagirl",
            name: "Unknown",
            gender: "Female",
            parent: "rina"
        },
        {
            id: "akhil",
            name: "Akhil Biswas",
            parent: "harinanda",
            kids: ["sanu"],
            life: "Akhil Pan Ghar",
            spouse: {
                id: "anita",
                name: "Anita Biswas"
            }
        },
        {
            id: "sanu",
            name: "Sanu Biswas",
            nickname: "Rono",
            parent: "akhil"
        },
        {
            id: "uttam",
            name: "Uttam Biswas",
            parent: "harinanda",
            kids: ["tanu", "ritu"],
            spouse: {
                id: "tithi",
                name: "Tithi Biswas"
            }
        },
        {
            id: "tanu",
            name: "Tanmoy Biswas",
            nickname: "Tanu",
            parent: "uttam"
        },
        {
            id: "ritu",
            name: "Sneha Biswas",
            nickname: "Ritu",
            gender: "Female",
            parent: "uttam"
        },
        {
            id: "goutam",
            name: "Goutam Biswas",
            parent: "harinanda",
            kids: ["goutamboy"],
            spouse: {
                id: "pampa",
                name: "Pampa Biswas"
            }
        },
        {
            id: "goutamboy",
            name: "Unknown",
            parent: "goutam"
        },
        {
            id: "kalipadabiswas",
            name: "Kalipada Biswas",
            parent: "chandramohan",
            kids: ["anjala", "chanchala", "dulal", "nani", "shyamal"],
            late: true,
            spouse: {
                id: "shobharani",
                name: "Shobha Rani Biswas",
                late: true
            }
        },
        {
            id: "madhulal",
            name: "Madhulal Sarkar",
            kids: ["tapas"],
            life: "+1 Daughter",
            spouse: {
                id: "anjala",
                name: "Anjala Sarkar",
                parent: "kalipadabiswas"
            }
        },
        {
            id: "tapas",
            name: "Tapas Sarkar",
            parent: "madhulal",
            life: "Married"
        },
        {
            id: "gobindo",
            name: "Gobindo Sarkar",
            kids: ["mampi"],
            life: "+1 Son",
            spouse: {
                id: "chanchala",
                name: "Chanchala Sarkar",
                parent: "kalipadabiswas"
            }
        },
        {
            id: "mampi",
            name: "Mampi Biswas",
            gender: "Female",
            parent: "gobindo"
        },
        {
            id: "dulal",
            name: "Dulal Biswas",
            parent: "kalipadabiswas",
            late: true
        },
        {
            id: "nani",
            name: "Nani Gopal Biswas",
            parent: "kalipadabiswas",
            kids: ["niloy", "tatai"],
            spouse: {
                id: "shikha",
                name: "Shikha Biswas"
            }
        },
        {
            id: "niloy",
            name: "Niloy Biswas",
            parent: "nani"
        },
        {
            id: "tatai",
            name: "Tatai Biswas",
            nickname: "Tatai",
            parent: "nani"
        },
        {
            id: "shyamal",
            name: "Shyamal Biswas",
            parent: "kalipadabiswas",
            late: true
        },
        {
            id: "rakesh",
            name: "Rakesh Sarkar",
            kids: ["bhalobasa", "shyamalsarkar", "amalsarkar"],
            life: "+1 Son",
            spouse: {
                id: "pagaldasi",
                name: "Pagaldasi Sarkar",
                parent: "chandramohan"
            }
        },
        {
            id: "bhalobasa",
            name: "Bhalobasa",
            parent: "rakesh"
        },
        {
            id: "shyamalsarkar",
            name: "Shyamal Sarkar",
            parent: "rakesh"
        },
        {
            id: "amalsarkar",
            name: "Amal Sarkar",
            parent: "rakesh"
        },
        {
            id: "deben",
            name: "Deben Biswas",
            parent: "chandramohan",
            kids: ["suman", "pinkisarkar", "sameer", "sanjib"],
            late: true,
            spouse: {
                id: "pushpa",
                name: "Pushpa Biswas",
                late: true
            }
        },
        {
            id: "suman",
            name: "Suman Biswas",
            parent: "deben",
            kids: ["tuni"],
            spouse: {
                id: "sumanwife",
                name: "Unknown"
            }
        },
        {
            id: "tuni",
            name: "Tuni",
            nickname: "Tuni",
            gender: "Female",
            parent: "suman"
        },
        {
            id: "gobindosarkar",
            name: "Gobindo Sarkar",
            spouse: {
                id: "pinkisarkar",
                name: "Pinki Sarkar",
                parent: "deben"
            }
        },
        {
            id: "sameer",
            name: "Sameer Biswas",
            parent: "deben",
            kids: ["pritam"],
            spouse: {
                id: "priyanka",
                name: "Priyanka Biswas"
            }
        },
        {
            id: "pritam",
            name: "Pritam Biswas",
            parent: "sameer"
        },
        {
            id: "sanjib",
            name: "Sanjib Biswas",
            nickname: "Patal",
            parent: "deben",
            life: "1 Son",
            spouse: {
                id: "shiuli",
                name: "Shiuli Biswas"
            }
        },
        {
            id: "harishchandra",
            name: "Harishchandra Biswas",
            parent: "chandramohan",
            kids: ["jhuma", "rumpa", "anwesha"],
            late: true,
            spouse: {
                id: "pratima",
                name: "Pratima Biswas",
                nickname: "Bengi"
            }
        },
        {
            id: "kartik",
            name: "Karthik",
            spouse: {
                id: "jhuma",
                name: "Jhuma",
                nickname: "Chumki",
                parent: "harishchandra"
            }
        },
        {
            id: "rumpahusband",
            name: "Unknown",
            kids: ["jhilikgirl"],
            spouse: {
                id: "rumpa",
                name: "Rumpa",
                nickname: "Jhilik",
                parent: "harishchandra"
            }
        },
        {
            id: "jhilikgirl",
            name: "Unknown",
            gender: "Female",
            parent: "rumpa"
        },
        {
            id: "anwesha",
            name: "Anwesha Biswas",
            nickname: "Chulu",
            parent: "harishchandra"
        },

        // ----------------------------------------------------------------
        // Mondal Branch (34 units)
        // ----------------------------------------------------------------
        {
            id: "binodbihari",
            name: "Binod Bihari Mondal",
            kids: ["rajbihari"],
            late: true
        },
        {
            id: "rajbihari",
            name: "Raj Bihari Mondal",
            parent: "binodbihari",
            kids: ["kunjabihari"],
            late: true
        },
        {
            id: "kunjabihari",
            name: "Kunja Bihari Mondal",
            parent: "rajbihari",
            kids: ["balaram", "amulya", "lakkhi"],
            late: true
        },
        {
            id: "balaram",
            name: "Balaram Mondal",
            parent: "kunjabihari",
            late: true
        },
        {
            id: "amulya",
            name: "Amulya Charan Mondal",
            parent: "kunjabihari",
            kids: ["jyotshna", "biswanath", "doli", "sandhya", "sushanta", "ratna"],
            life: "Expired.1991",
            late: true,
            spouse: {
                id: "kamala",
                name: "Kamala Rani Mondal",
                parent: "balarammitra",
                life: "Expired.1993",
                late: true
            }
        },
        {
            id: "prafulla",
            name: "Prafulla Kar",
            kids: ["pradip", "runu", "jhunu", "satyajit"],
            life: "Assam",
            spouse: {
                id: "jyotshna",
                name: "Jyotshna Kar",
                parent: "amulya",
                life: "Expired.2025",
                late: true
            }
        },
        {
            id: "pradip",
            name: "Pradip Kar",
            parent: "prafulla"
        },
        {
            id: "runu",
            name: "Runu",
            gender: "Female",
            parent: "prafulla"
        },
        {
            id: "jhunu",
            name: "Jhunu",
            gender: "Female",
            parent: "prafulla"
        },
        {
            id: "satyajit",
            name: "Satyajit Kar",
            nickname: "Bacchu",
            parent: "prafulla"
        },
        {
            id: "biswanath",
            name: "Biswanath Singha",
            parent: "kamala",
            kids: ["bikram", "hasi"],
            life: "Expired.2014",
            late: true,
            spouse: {
                id: "santana",
                name: "Santana Singha"
            }
        },
        {
            id: "bikram",
            name: "Bikram Singha",
            nickname: "Bubai",
            parent: "biswanath",
            kids: ["shreyashi", "tanisha"],
            spouse: {
                id: "mousona",
                name: "Mousona Singha"
            }
        },
        {
            id: "shreyashi",
            name: "Shreyashi Singha",
            nickname: "Boni",
            gender: "Female",
            parent: "bikram"
        },
        {
            id: "tanisha",
            name: "Tanisha Singha",
            nickname: "Jayati",
            gender: "Female",
            parent: "bikram"
        },
        {
            id: "baban",
            name: "Baban Karmakar",
            spouse: {
                id: "hasi",
                name: "Hasi Karmakar",
                parent: "biswanath"
            }
        },
        {
            id: "dilip",
            name: "Dilip Das",
            kids: ["pinki", "tusi", "amit"],
            spouse: {
                id: "doli",
                name: "Doli Das",
                parent: "kamala"
            }
        },
        {
            id: "raja",
            name: "Raja Sarkar",
            kids: ["rittika", "priyankshu"],
            spouse: {
                id: "pinki",
                name: "Pinki Sarkar",
                parent: "dilip"
            }
        },
        {
            id: "rittika",
            name: "Rittika Sarkar",
            nickname: "Gungun",
            gender: "Female",
            parent: "raja"
        },
        {
            id: "priyankshu",
            name: "Priyankshu Sarkar",
            nickname: "Shreyan",
            parent: "raja"
        },
        {
            id: "subhamay",
            name: "Subhamay Dutta",
            nickname: "Appai",
            kids: ["sounak", "sunvi"],
            spouse: {
                id: "tusi",
                name: "Tusi Dutta",
                parent: "dilip"
            }
        },
        {
            id: "sounak",
            name: "Sounak Dutta",
            nickname: "Ayan",
            parent: "subhamay",
            life: "Student"
        },
        {
            id: "sunvi",
            name: "Sunvi Dutta",
            nickname: "Rai",
            gender: "Female",
            parent: "subhamay",
            life: "Student"
        },
        {
            id: "amit",
            name: "Amit Das",
            parent: "dilip",
            kids: ["samriddhi"],
            spouse: {
                id: "gouri",
                name: "Gouri Das"
            }
        },
        {
            id: "samriddhi",
            name: "Samriddhi Das",
            nickname: "Gini",
            gender: "Female",
            parent: "amit"
        },
        {
            id: "biswanathmaitra",
            name: "Biswanath Maitra",
            nickname: "Pradip",
            kids: ["siddhartha", "rahul"],
            spouse: {
                id: "sandhya",
                name: "Sandhya Maitra",
                parent: "kamala"
            }
        },
        {
            id: "siddhartha",
            name: "Siddhartha Maitra",
            nickname: "Pappa",
            parent: "biswanathmaitra",
            kids: ["pappaboy"],
            spouse: {
                id: "lovely",
                name: "Lovely Maitra"
            }
        },
        {
            id: "pappaboy",
            name: "Unknown",
            parent: "siddhartha"
        },
        {
            id: "rahul",
            name: "Rahul Maitra",
            nickname: "Appu",
            parent: "biswanathmaitra",
            spouse: {
                id: "debjani",
                name: "Debjani Mahapatra"
            }
        },
        {
            id: "sushanta",
            name: "Sushanta Singha",
            parent: "kamala",
            kids: ["tultuli", "prasenjit", "ujjal"],
            spouse: {
                id: "jogumaya",
                name: "Jogumaya Singha",
                nickname: "Shikha"
            }
        },
        {
            id: "tultulihusband",
            name: "Unknown",
            kids: ["tultuligirl"],
            spouse: {
                id: "tultuli",
                name: "Tultuli",
                parent: "sushanta"
            }
        },
        {
            id: "tultuligirl",
            name: "Unknown",
            gender: "Female",
            parent: "tultuli"
        },
        {
            id: "prasenjit",
            name: "Prasenjit Singha",
            nickname: "Chotka",
            parent: "sushanta"
        },
        {
            id: "ujjal",
            name: "Ujjal Singha",
            nickname: "Kalu",
            parent: "sushanta"
        },
        {
            id: "lakkhi",
            name: "Lakkhi Mondal",
            parent: "kunjabihari",
            late: true
        },

        // ----------------------------------------------------------------
        // Mitra Branch (8 units)
        // ----------------------------------------------------------------
        {
            id: "balarammitra",
            name: "Balaram Mitra",
            kids: ["kalipada", "kamala"],
            late: true
        },
        {
            id: "kalipada",
            name: "Kalipada Mitra",
            parent: "balarammitra",
            kids: ["jibon", "bapi", "tabbu", "chobi", "rubi", "mamoni"],
            late: true,
            spouse: {
                id: "munu",
                name: "Munu Mitra",
                late: true
            }
        },
        {
            id: "jibon",
            name: "Jibon Mitra",
            parent: "kalipada"
        },
        {
            id: "bapi",
            name: "Bapi Mitra",
            parent: "kalipada"
        },
        {
            id: "tabbu",
            name: "Tabbu Mitra",
            parent: "kalipada"
        },
        {
            id: "chobi",
            name: "Chobi Mitra",
            gender: "Female",
            parent: "kalipada"
        },
        {
            id: "rubi",
            name: "Rubi Mitra",
            gender: "Female",
            parent: "kalipada"
        },
        {
            id: "mamoni",
            name: "Mamoni Mitra",
            gender: "Female",
            parent: "kalipada"
        },

        // ----------------------------------------------------------------
        // Roy Branch (5 units)
        // ----------------------------------------------------------------
        {
            id: "samarendu",
            name: "Samarendu Chandra Roy",
            kids: ["chitra", "jui", "tapash"],
            late: true,
            spouse: {
                id: "niyoti",
                name: "Niyoti Roy",
                late: true
            }
        },
        {
            id: "chirantan",
            name: "Chirantan Sarkar",
            nickname: "Khokon",
            kids: ["sayantan"],
            spouse: {
                id: "jui",
                name: "Jui Sarkar",
                parent: "samarendu"
            }
        },
        {
            id: "sayantan",
            name: "Sayantan Sarkar",
            nickname: "Babai",
            parent: "chirantan",
            spouse: {
                id: "srija",
                name: "Srija"
            }
        },
        {
            id: "tapash",
            name: "Tapash Roy",
            parent: "samarendu",
            kids: ["saswata"],
            spouse: {
                id: "hema",
                name: "Hema Roy"
            }
        },
        {
            id: "saswata",
            name: "Saswata Roy",
            nickname: "Rick",
            parent: "tapash"
        },

        // ----------------------------------------------------------------
        // Bose Branch (33 units)
        // ----------------------------------------------------------------
        {
            id: "satish",
            name: "Satish Chandra Bose",
            kids: ["nirmalbose", "gopalbose", "nepalbose", "malati", "bhupal", "arati", "poli", "suchitra", "tushar", "manju"],
            late: true,
            spouse: {
                id: "gita",
                name: "Gita Rani Bose",
                life: "Expired.2003",
                late: true
            }
        },
        {
            id: "nirmalbose",
            name: "Nirmal Kumar Bose",
            parent: "satish",
            late: true
        },
        {
            id: "gopalbose",
            name: "Gopal Bose",
            parent: "satish",
            kids: ["sathibose", "arundhati", "koushikbose"],
            late: true,
            spouse: {
                id: "sumitra",
                name: "Sumitra Bose"
            }
        },
        {
            id: "sathibose",
            name: "Sathi Bose",
            gender: "Female",
            parent: "gopalbose",
            life: "Married, Mother"
        },
        {
            id: "nihar",
            name: "Nihar Kanti Nath",
            life: "Father",
            spouse: {
                id: "arundhati",
                name: "Arundhati Nath",
                parent: "gopalbose"
            }
        },
        {
            id: "koushikbose",
            name: "Koushik Bose",
            parent: "gopalbose",
            life: "Married"
        },
        {
            id: "nepalbose",
            name: "Nepal Bose",
            parent: "satish",
            life: "Expired.18yo",
            late: true
        },
        {
            id: "malati",
            name: "Malati Bose",
            parent: "satish",
            late: true
        },
        {
            id: "bhupal",
            name: "Bhupal Kanti Bose",
            nickname: "Bhepu",
            parent: "satish",
            kids: ["anamika"],
            spouse: {
                id: "chitra",
                name: "Chitra Bose",
                parent: "samarendu"
            }
        },
        {
            id: "swapan",
            name: "Swapan Biswas",
            kids: ["koushik", "moumita"],
            spouse: {
                id: "arati",
                name: "Arati Biswas",
                parent: "satish"
            }
        },
        {
            id: "koushik",
            name: "Koushik Biswas",
            parent: "swapan",
            kids: ["koushikgirl"],
            life: "Married, Father",
            spouse: {
                id: "manu",
                name: "Manu"
            }
        },
        {
            id: "koushikgirl",
            name: "Unknown",
            gender: "Female",
            parent: "koushik"
        },
        {
            id: "joy",
            name: "Joy",
            kids: ["jhilik"],
            spouse: {
                id: "moumita",
                name: "Moumita",
                parent: "swapan"
            }
        },
        {
            id: "jhilik",
            name: "Jhilik",
            gender: "Female",
            parent: "joy"
        },
        {
            id: "sunildas",
            name: "Sunil Das",
            kids: ["tumpa", "potan", "anuradha", "supriyo"],
            spouse: {
                id: "poli",
                name: "Poli Das",
                parent: "satish"
            }
        },
        {
            id: "ajay",
            name: "Ajay Chakraborty",
            kids: ["anirban"],
            spouse: {
                id: "tumpa",
                name: "Tumpa Chakraborty",
                parent: "sunildas"
            }
        },
        {
            id: "anirban",
            name: "Anirban Chakroborty",
            nickname: "Bumba",
            parent: "ajay",
            kids: ["anirbangirl", "anirbanboy"],
            spouse: {
                id: "miu",
                name: "Miu Chakroborty"
            }
        },
        {
            id: "anirbanboy",
            name: "Unknown",
            parent: "anirban"
        },
        {
            id: "anirbangirl",
            name: "Unknown",
            gender: "Female",
            parent: "anirban"
        },
        {
            id: "pinku",
            name: "Pinku",
            nickname: "Pinku",
            kids: ["bura"],
            spouse: {
                id: "potan",
                name: "Potan",
                parent: "sunildas"
            }
        },
        {
            id: "bura",
            name: "Bura",
            nickname: "Bura",
            parent: "pinku"
        },
        {
            id: "sukanto",
            name: "Sukanto Mallick",
            kids: ["anurag"],
            spouse: {
                id: "anuradha",
                name: "Anuradha Mallick",
                nickname: "Tuli",
                parent: "sunildas"
            }
        },
        {
            id: "anurag",
            name: "Anurag Mallick",
            nickname: "Nadu",
            parent: "sukanto"
        },
        {
            id: "supriyo",
            name: "Supriyo Das",
            nickname: "Bhutu",
            parent: "sunildas",
            kids: ["diya"],
            spouse: {
                id: "padma",
                name: "Padma Das"
            }
        },
        {
            id: "diya",
            name: "Diya Das",
            gender: "Female",
            parent: "supriyo"
        },
        {
            id: "swapanpaul",
            name: "Swapan Paul",
            kids: ["ujjalpaul"],
            spouse: {
                id: "suchitra",
                name: "Suchitra Paul",
                nickname: "Babli, Bai Pisi",
                parent: "satish"
            }
        },
        {
            id: "ujjalpaul",
            name: "Ujjal Paul",
            nickname: "Laltu",
            parent: "swapanpaul",
            kids: ["uddipan"],
            spouse: {
                id: "priya",
                name: "Priya Debnath",
                parent: "priyafather"
            }
        },
        {
            id: "uddipan",
            name: "Uddipan Paul",
            nickname: "Laddu",
            parent: "ujjalpaul"
        },
        {
            id: "tushar",
            name: "Tushar Kanti Bose",
            nickname: "Nono",
            parent: "satish",
            kids: ["tanmoy"],
            spouse: {
                id: "manjubose",
                name: "Manju Bose"
            }
        },
        {
            id: "tanmoy",
            name: "Tanmoy Bose",
            nickname: "Bhanchu",
            parent: "tushar",
            kids: ["tirtha"],
            spouse: {
                id: "shilpi",
                name: "Shilpi Bose"
            }
        },
        {
            id: "tirtha",
            name: "Tirthankar Bose",
            nickname: "Guddu",
            parent: "tanmoy"
        },
        {
            id: "dhiren",
            name: "Dhiren Nandi",
            nickname: "Haru",
            kids: ["avik"],
            late: true,
            spouse: {
                id: "manju",
                name: "Manju Nandi",
                nickname: "Buriya, Kutti Pisi",
                parent: "satish"
            }
        },
        {
            id: "avik",
            name: "Avik Nandi",
            parent: "dhiren"
        },

        // ----------------------------------------------------------------
        // Debnath Branch (2 units)
        // ----------------------------------------------------------------
        {
            id: "priyagrandfather",
            name: "Unknown",
            kids: ["priyafather"],
            spouse: {
                id: "priyagrandmother",
                name: "Unknown"
            }
        },
        {
            id: "priyafather",
            name: "Unknown",
            parent: "priyagrandfather",
            kids: ["priya"],
            spouse: {
                id: "savitri",
                name: "Savitri Debnath"
            }
        }
    ]
};
