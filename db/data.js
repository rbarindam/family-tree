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
        }
    },
    sandeep: {
        name: 'Sandeep Biswas',
        nickname: 'Apu',
        parent: 'sunil',
        spouse: {
            id: 'paromita',
            name: 'Paromita Mondal Biswas'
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
        }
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
        kids: ['biswanath', 'doli', 'sandhya', 'chotomama', 'ratna'],
        spouse: {
            id: 'kamala',
            name: 'Kamala Rani Mondal'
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
        parent: 'gouranga'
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
        }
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
    }
};

const checkId = (() => {
    const _ids = new Set();
    return (id) => {
        if( _ids.has(id) ) {
            console.error('Duplicate ID: ' + id);
        } else {
            _ids.add(id);
        }
    }
});

const spouses = (() => {
    const _spouseIndex = {};
    Object.entries(family).forEach(([id, details]) => {
        checkId(id);
        if( details.spouse?.id ) {
            _spouseIndex[details.spouse.id] = id;
            checkId(details.spouse.id);
        }
    });
    return _spouseIndex;
})();

var data = {
    focus: location.search.replace(/\?focus=([a-zA-Z]+)?$/, "$1") || 'gopalmajhi',
    byId: (id) => id && (family[id] || (spouses[id] && family[spouses[id]])),
    trueSelf: (id) => family[id] ? family[id] : data.byId(id).spouse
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
        self.life = self.life || 'X-X';
        self.image = `/db/images/${self.id}.jpg`;

        if( self.late ) {
            self.name = 'Lt. ' + self.name;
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
