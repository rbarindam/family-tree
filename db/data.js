const family = {
    gopalmajhi: {
        name: 'Gopal Majhi',
        kids: ['someone', 'someone', 'chandramohan'],
        late: true
    },
    chandramohan: {
        name: 'Chandra Mohan Biswas',
        parent: 'gopalmajhi',
        kids: ['harinanda'],
        late: true
    },
    harinanda: {
        name: 'Harinanda Biswas',
        parent: 'chandramohan',
        kids: ['sunil', 'nikhil', 'swarna', 'tara', 'akhil', 'uttam', 'goutam'],
        spouse: {
            id: 'sushila',
            name: 'Sushila Biswas',
            life: 'Exp.2019',
            late: true
        },
        late: true
    },
    sunil: {
        name: 'Sunil Biswas',
        parent: 'harinanda',
        kids: ['sandeep', 'surabhi'],
        spouse: {
            id: 'manoroma',
            name: 'Manoroma Biswas'
        },
        life: 'Retired'
    },
    sandeep: {
        name: 'Sandeep Biswas',
        nickname: 'Apu',
        parent: 'sunil',
        spouse: {
            id: 'paromita',
            name: 'Paromita Mondal Biswas',
            life: 'Mahendi'
        }
    },
    prasenjit: {
        name: 'Prasenjit Biswas',
        spouse: {
            id: 'surabhi',
            name: 'Surabhi Biswas',
            parent: 'sunil'
        }
    },
    nikhil: {
        name: 'Nikhil Biswas',
        parent: 'harinanda',
        kids: ['arindam', 'sreelekha'],
        spouse: {
            id: 'ratna',
            name: 'Ratna Biswas',
            parent: 'amulya'
        },
        life: 'Retired'
    },
    arindam: {
        name: 'Arindam Biswas',
        nickname: 'Raju',
        parent: 'nikhil',
        spouse: {
            id: 'anamika',
            name: 'Anamika Biswas',
            nickname: 'Moon',
            parent: 'bhupal'
        }
    },
    sreelekha: {
        gender: 'Female',
        name: 'Sreelekha Biswas',
        nickname: 'Neha',
        parent: 'nikhil'
    },
    amulya: {
        name: 'Amulya Charan Mondal',
        parent: 'kunjabihari',
        kids: ['jyotshna', 'biswanath', 'doli', 'sandhya', 'sushanta', 'ratna'],
        spouse: {
            id: 'kamala',
            name: 'Kamala Rani Mondal',
            parent: 'balarammitra',
            late: true
        },
        life: "Exp.1991",
        late: true
    },
    balarammitra: {
        name: 'Balaram Mitra',
        kids: ['kalipada', 'kamala'],
        late: true
    },
    kalipada: {
        name: 'Kalipada Mitra',
        parent: 'balarammitra',
        kids: ['jibon', 'bapi', 'tabbu', 'chobi', 'rubi', 'mamoni'],
        spouse: {
            id: 'munu',
            name: 'Munu Mitra',
            late: true
        },
        late: true
    },
    jibon: {
        name: 'Jibon Mitra',
        parent: 'kalipada'
    },
    bapi: {
        name: 'Bapi Mitra',
        parent: 'kalipada'
    },
    tabbu: {
        name: 'Tabbu Mitra',
        parent: 'kalipada'
    },
    chobi: {
        gender: 'Female',
        name: 'Chobi Mitra',
        parent: 'kalipada'
    },
    rubi: {
        gender: 'Female',
        name: 'Rubi Mitra',
        parent: 'kalipada'
    },
    mamoni: {
        gender: 'Female',
        name: 'Mamoni Mitra',
        parent: 'kalipada'
    },
    kunjabihari: {
        name: 'Kunja Bihari Mondal',
        parent: 'rajbihari',
        kids: ['balaram', 'amulya', 'lakkhi'],
        late: true
    },
    balaram: {
        name: 'Balaram Mondal',
        parent: 'kunjabihari',
        late: true
    },
    lakkhi: {
        name: 'Lakkhi Mondal',
        parent: 'kunjabihari',
        late: true
    },
    rajbihari: {
        name: 'Raj Bihari Mondal',
        parent: 'binodbihari',
        kids: ['kunjabihari'],
        late: true
    },
    binodbihari: {
        name: 'Binod Bihari Mondal',
        kids: ['rajbihari'],
        late: true
    },
    prafulla: {
        name: 'Prafulla',
        parent: 'amulya',
        kids: ['pradip', 'runu', 'jhunu', 'bacchu'],
        spouse: {
            id: 'jyotshna',
            name: 'Jyotshna'
        }
    },
    pradip: {
        name: 'Pradip',
        parent: 'prafulla'
    },
    runu: {
        gender: 'Female',
        name: 'Runu',
        parent: 'prafulla'
    },
    jhunu: {
        gender: 'Female',
        name: 'Jhunu',
        parent: 'prafulla'
    },
    bacchu: {
        name: 'Bacchu',
        parent: 'prafulla'
    },
    biswanath: {
        name: 'Biswanath Singha',
        parent: 'kamala',
        kids: ['bikram', 'hasi'],
        spouse: {
            id: 'santana',
            name: 'Santana Singha'
        }
    },
    bikram: {
        name: 'Bikram Singha',
        parent: 'biswanath',
        kids: ['shreyashi', 'tanisha'],
        spouse: {
            id: 'mousona',
            name: 'Mousona Singha'
        }
    },
    shreyashi: {
        gender: 'Female',
        name: 'Shreyashi Singha',
        nickname: 'Boni',
        parent: 'bikram'
    },
    tanisha: {
        gender: 'Female',
        name: 'Tanisha Singha',
        nickname: 'Jayatree',
        parent: 'bikram'
    },
    baban: {
        name: 'Baban',
        spouse: {
            id: 'hasi',
            name: 'Hasi',
            parent: 'biswanath'
        }
    },
    dilip: {
        name: 'Dilip Das',
        kids: ['pinki', 'tusi', 'amit'],
        spouse: {
            id: 'doli',
            name: 'Doli Das',
            parent: 'kamala'
        }
    },
    raja: {
        name: 'Raja Sarkar',
        kids: ['rittika', 'priyankshu'],
        spouse: {
            id: 'pinki',
            name: 'Pinki Sarkar',
            parent: 'dilip'
        }
    },
    rittika: {
        gender: 'Female',
        name: 'Rittika Sarkar',
        nickname: 'Gungun',
        parent: 'raja'
    },
    priyankshu: {
        name: 'Priyankshu Sarkar',
        nickname: 'Shreyan',
        parent: 'raja'
    },
    subhamay: {
        name: 'Subhamay Dutta',
        nickname: 'Appai',
        kids: ['sounak', 'sunvi'],
        spouse: {
            id: 'tusi',
            name: 'Tusi Dutta',
            parent: 'dilip'
        }
    },
    sounak: {
        name: "Sounak Dutta",
        nickname: "Ayan",
        parent: "subhamay",
        life: "Student"
    },
    sunvi: {
        gender: "Female",
        name: "Sunvi Dutta",
        nickname: "Rai",
        parent: "subhamay",
        life: "Student"
    },
    amit: {
        name: 'Amit Das',
        parent: 'dilip',
        kids: ['newborn|2021'],
        spouse: {
            id: 'gouri',
            name: 'Gouri Das'
        }
    },
    biswanathmaitra: {
        name: 'Biswanath Maitra',
        nickname: 'Pradip',
        kids: ['siddhartha', 'rahul'],
        spouse: {
            id: 'sandhya',
            name: 'Sandhya Maitra',
            parent: 'kamala'
        }
    },
    siddhartha: {
        name: 'Siddhartha Maitra',
        nickname: 'Pappa',
        parent: 'biswanathmaitra',
        kids: [], // TODO: there's a boy
        spouse: {
            id: 'lovely',
            name: 'Lovely Maitra'
        }
    },
    rahul: {
        name: 'Rahul Maitra',
        nickname: 'Appu',
        parent: 'biswanathmaitra',
        // spouse: {} TODO: boudir naam ta jante hobe
    },
    sushanta: {
        name: 'Sushanta Singha',
        parent: 'kamala',
        kids: ['tultuli', 'prasenjit', 'ujjal'],
        spouse: {
            id: 'jogumaya',
            name: 'Jogumaya Singha',
            nickname: 'Shikha'
        }
    },
    tultuli: {
        name: 'Tultuli',
        parent: 'sushanta'
    },
    prasenjit: {
        name: 'Prasenjit Singha',
        nickname: 'Chotka',
        parent: 'sushanta'
    },
    ujjal: {
        name: 'Ujjal Singha',
        nickname: 'kalu',
        parent: 'sushanta'
    },
    gouranga: {
        name: 'Gouranga Sarkar',
        kids: ['mona', 'sujata'],
        spouse: {
            id: 'swarna',
            name: 'Swarna Sarkar',
            parent: 'harinanda'
        }
    },
    mona: {
        name: 'Mona',
        parent: 'gouranga',
        late: true
    },
    /* TODO: sujata's husband name, surname & probably names of parent-in-laws */
    sujata: {
        gender: 'Female',
        name: 'Sujata',
        kids: ['shan'],
        parent: 'gouranga'
    },
    shan: {
        name: 'Shan',
        parent: 'sujata'
    },
    /* TODO: surname */
    nidhir: {
        name: 'Nidhir',
        kids: ['rina'],
        spouse: {
            id: 'tara',
            name: 'Tara',
            parent: 'harinanda'
        }
    },
    rana: {
        name: 'Rana',
        spouse: {
            id: 'rina',
            name: 'Rina',
            nickname: 'Nipa',
            parent: 'nidhir'
        }
    },
    akhil: {
        name: 'Akhil Biswas',
        parent: 'harinanda',
        kids: ['sanu'],
        spouse: {
            id: 'anita',
            name: 'Anita Biswas'
        },
        life: 'Akhil Pan Ghar'
    },
    sanu: {
        name: 'Sanu Biswas',
        nickname: 'Rono',
        parent: 'akhil'
    },
    uttam: {
        name: 'Uttam Biswas',
        parent: 'harinanda',
        kids: ['tanu', 'ritu'],
        spouse: {
            id: 'tithi',
            name: 'Tithi Biswas'
        }
    },
    tanu: {
        name: 'Tanu Biswas',
        parent: 'uttam'
    },
    ritu: {
        name: 'Ritu Biswas',
        parent: 'uttam'
    },
    goutam: {
        name: 'Goutam Biswas',
        parent: 'harinanda',
        spouse: {
            id: 'pampa',
            name: 'Pampa Biswas'
        }
    },
    bhupal: {
        name: 'Bhupal Kanti Bose',
        kids: ['anamika'],
        spouse: {
            id: 'chitra',
            name: 'Chitra Bose'
        }
    },
    tushar: {
        name: 'Tushar Kanti Bose',
        nickname: 'Nono',
        kids: ['tanmoy'],
        spouse: {
            id: 'manju',
            name: 'Manju Bose'
        }
    },
    tanmoy: {
        name: 'Tanmoy Bose',
        parent: 'tushar'
    },
    ujjalpaul: {
        name: 'Ujjal Pal',
    }
};

const checkId = (() => {
    const _ids = new Set();
    let alertUser = () => alert('Duplicate IDs found.\nCheck logs for details.');
    return (id) => {
        if( _ids.has(id) ) {
            console.error('Duplicate ID: ' + id);
            alertUser();
            alertUser = () => {};
        } else {
            _ids.add(id);
        }
    }
});

const spouses = {};
const nameIndex = [];

const indexIdName = (() => {
    const isMatch = (query, property) => property.includes(query);
    const bothMatches = (name, nickname) => {
        return (query) => isMatch(query, name) || isMatch(query, nickname);
    };
    const onlyMatches = (name) => {
        return (query) => isMatch(query, name);
    };

    return (self, id) => {
        id = id || self.id;
        checkId(id);
    
        const name = self.name.toLowerCase();
        const nickname = self.nickname?.toLowerCase();
    
        nameIndex.push({
            check: nickname ? bothMatches(name, nickname) : onlyMatches(name),
            person: self
        });
    }
})();

(function createIndexes() {
    Object.entries(family).forEach(([id, details]) => {
        indexIdName(details, id);
        if( details.spouse?.id ) {
            spouses[details.spouse.id] = id;
            indexIdName(details.spouse);
        }
    });
})();

var data = {
    focus: location.search.replace(/\?focus=([a-zA-Z]+)?$/, "$1") || 'gopalmajhi',
    byId: (id) => id && (family[id] || (spouses[id] && family[spouses[id]])),
    trueSelf: (id) => family[id] ? family[id] : data.byId(id).spouse,
    byName: (query) => {
        query = query.toLowerCase();
        return nameIndex.filter(e => e.check(query)).map(e => e.person);
    }
};

(function _preprocess() {

    const putCalling = (() => {
        const calling = { Male: 'his', Female: 'her' };
        return (self) => self.calling = calling[self.gender];
    })();
    const putGender = (() => {
        return (self, gender) => {
            self.gender = gender;
            putCalling(self);
        }
    })();

    const doCommons = (self) => {
        self.color = Object.randomColor();
        self.image = `/db/images/${self.id}.jpg`;

        if( self.late ) {
            if( !self.life ) self.life = "Expired";
            else if( !/Exp/i.test(self.life) ) self.life += ", Expired";
        }

        if( !data.byId(self.parent) ) {
            self.parent = '';
        }
    }

    const flipGender = { Male: 'Female', Female: 'Male' };
    Object.entries(family).forEach(([id, self]) => {

        // self
        self.id = id;
        self.kids = self.kids?.filter(kid => !!data.byId(kid)) || [];
        doCommons(self);

        if( !self.gender ) {
            putGender(self, 'Male');
        } else {
            putCalling(self);
        }

        // spouse
        if( self.spouse ) {
            putGender(self.spouse, flipGender[self.gender]);
            doCommons(self.spouse);
        }
    });
})();
