const people = [{
    id: 'gopalmajhi',
    name: 'Gopal Majhi',
    kids: ['chandramohan'],
    late: true
}, {
    id: 'chandramohan',
    name: 'Chandra Mohan Biswas',
    parent: 'gopalmajhi',
    kids: ['harinanda', 'kalipadabiswas', 'pagaldasi', 'deben', 'harishchandra'],
    late: true
}, {
    id: 'kalipadabiswas',
    name: 'Kalipada Biswas',
    parent: 'chandramohan',
    kids: ['anjala', 'chanchala', 'dulal', 'nani', 'shyamal'],
    spouse: {
        id: 'shobharani',
        name: 'Shobha Rani Biswas',
        late: true
    },
    late: true
}, {
    id: 'madhulal',
    name: 'Madhulal Sarkar',
    kids: ['tapas'],
    spouse: {
        id: 'anjala',
        name: 'Anjala Sarkar',
        parent: 'kalipadabiswas'
    },
    life: '+1 Daughter'
}, {
    id: 'tapas',
    name: 'Tapas Sarkar',
    parent: 'madhulal',
    life: 'Married'
}, {
    id: 'gobindo',
    name: 'Gobindo Sarkar',
    kids: ['mampi'],
    spouse: {
        id: 'chanchala',
        name: 'Chanchala Sarkar',
        parent: 'kalipadabiswas'
    },
    life: '+1 Son'
}, {
    gender: 'Female',
    id: 'mampi',
    name: 'Mampi Biswas',
    parent: 'gobindo'
}, {
    id: 'dulal',
    name: 'Dulal Biswas',
    parent: 'kalipadabiswas',
    late: true
}, {
    id: 'nani',
    name: 'Nani Gopal Biswas',
    parent: 'kalipadabiswas',
    kids: ['niloy', 'tatai'],
    spouse: {
        id: 'shikha',
        name: 'Shikha Biswas'
    }
}, {
    id: 'niloy',
    name: 'Niloy Biswas',
    parent: 'nani'
}, {
    id: 'tatai',
    name: 'Tatai Biswas',
    nickname: 'Tatai',
    parent: 'nani'
}, {
    id: 'shyamal',
    name: 'Shyamal Biswas',
    parent: 'kalipadabiswas',
    late: true
}, {
    id: 'rakesh',
    name: 'Rakesh Sarkar',
    kids: ['bhalobasa', 'shyamalsarkar', 'amalsarkar'],
    spouse: {
        id: 'pagaldasi',
        name: 'Pagaldasi Sarkar',
        parent: 'chandramohan'
    },
    life: '+1 Son'
}, {
    id: 'bhalobasa',
    name: 'Bhalobasa',
    parent: 'rakesh'
}, {
    id: 'shyamalsarkar',
    name: 'Shyamal Sarkar',
    parent: 'rakesh'
}, {
    id: 'amalsarkar',
    name: 'Amal Sarkar',
    parent: 'rakesh'
}, {
    id: 'deben',
    name: 'Deben Biswas',
    parent: 'chandramohan',
    kids: ['suman', 'pinkisarkar', 'sameer', 'sanjib'],
    spouse: {
        id: 'pushpa',
        name: 'Pushpa Biswas',
        late: true
    },
    late: true
}, {
    id: 'suman',
    name: 'Suman Biswas',
    parent: 'deben',
    kids: ['tuni'],
    spouse: {
        id: 'sumanwife',
        name: 'Unknown'
    }
}, {
    gender: 'Female',
    id: 'tuni',
    name: 'Tuni',
    nickname: 'Tuni',
    parent: 'suman'
}, {
    id: 'sameer',
    name: 'Sameer Biswas',
    parent: 'deben',
    kids: ['pritam'],
    spouse: {
        id: 'priyanka',
        name: 'Priyanka Biswas'
    }
}, {
    id: 'pritam',
    name: 'Pritam Biswas',
    parent: 'sameer'
}, {
    id: 'gobindosarkar',
    name: 'Gobindo Sarkar',
    spouse: {
        id: 'pinkisarkar',
        name: 'Pinki Sarkar',
        parent: 'deben'
    }
}, {
    id: 'sanjib',
    name: 'Sanjib Biswas',
    nickname: 'Patal',
    parent: 'deben',
    kids: [],
    spouse: {
        id: 'shiuli',
        name: 'Shiuli Biswas'
    },
    life: '1 Son'
}, {
    id: 'harishchandra',
    name: 'Harishchandra Biswas',
    parent: 'chandramohan',
    kids: ['jhuma', 'rumpa', 'anwesha'],
    spouse: {
        id: 'pratima',
        name: 'Pratima Biswas',
        nickname: 'Bengi'
    },
    late: true
}, {
    id: 'kartik',
    name: 'Karthik',
    spouse: {
        id: 'jhuma',
        name: 'Jhuma',
        nickname: 'Chumki',
        parent: 'harishchandra'
    }
}, {
    id: 'rumpahusband',
    name: 'Unknown',
    spouse: {
        id: 'rumpa',
        name: 'Rumpa',
        nickname: 'Jhilik',
        parent: 'harishchandra'
    },
    kids: ['jhilikgirl']
}, {
    id: 'jhilikgirl',
    name: 'Unknown',
    parent: 'rumpa',
    gender: 'Female'
}, {
    id: 'anwesha',
    name: 'Anwesha Biswas',
    nickname: 'Chulu',
    parent: 'harishchandra'
}, {
    id: 'harinanda',
    name: 'Harinanda Biswas',
    parent: 'chandramohan',
    kids: ['sunil', 'nikhil', 'swarna', 'tara', 'akhil', 'uttam', 'goutam'],
    spouse: {
        id: 'sushila',
        name: 'Sushila Biswas',
        life: 'Expired.2019',
        late: true
    },
    late: true
}, {
    id: 'sunil',
    name: 'Sunil Biswas',
    parent: 'harinanda',
    kids: ['sandeep', 'surabhi'],
    spouse: {
        id: 'manoroma',
        name: 'Manoroma Biswas'
    },
    life: 'Retired'
}, {
    id: 'sandeep',
    name: 'Sandeep Biswas',
    nickname: 'Apu',
    parent: 'sunil',
    kids: ['srihan'],
    spouse: {
        id: 'paromita',
        name: 'Paromita Mondal Biswas',
        nickname: 'Guria'
    }
}, {
    id: 'srihan',
    name: 'Srihan Biswas',
    parent: 'sandeep',
}, {
    id: 'prasenjitbiswas',
    name: 'Prasenjit Biswas',
    kids: ['samriddha'],
    spouse: {
        id: 'surabhi',
        name: 'Surabhi Biswas',
        parent: 'sunil'
    }
}, {
    id: 'samriddha',
    name: 'Samriddha Biswas',
    parent: 'surabhi',
    gender: 'Female'
}, {
    id: 'nikhil',
    name: 'Nikhil Biswas',
    parent: 'harinanda',
    kids: ['arindam', 'sreelekha'],
    spouse: {
        id: 'ratna',
        name: 'Ratna Biswas',
        parent: 'amulya'
    },
    life: 'Retired'
}, {
    id: 'arindam',
    name: 'Arindam Biswas',
    nickname: 'Raju',
    parent: 'nikhil',
    kids: ['advik'],
    spouse: {
        id: 'anamika',
        name: 'Anamika Biswas',
        nickname: 'Moon',
        parent: 'bhupal'
    }
}, {
    id: 'sreelekha',
    gender: 'Female',
    name: 'Sreelekha Biswas',
    nickname: 'Neha',
    parent: 'nikhil'
}, {
    id: 'advik',
    name: 'Advik Biswas',
    nickname: 'Abhi, Neel',
    parent: 'arindam'
}, {
    id: 'amulya',
    name: 'Amulya Charan Mondal',
    parent: 'kunjabihari',
    kids: ['jyotshna', 'biswanath', 'doli', 'sandhya', 'sushanta', 'ratna'],
    spouse: {
        id: 'kamala',
        name: 'Kamala Rani Mondal',
        parent: 'balarammitra',
        late: true,
        life: "Expired.1993"
    },
    life: "Expired.1991",
    late: true
}, {
    id: 'balarammitra',
    name: 'Balaram Mitra',
    kids: ['kalipada', 'kamala'],
    late: true
}, {
    id: 'kalipada',
    name: 'Kalipada Mitra',
    parent: 'balarammitra',
    kids: ['jibon', 'bapi', 'tabbu', 'chobi', 'rubi', 'mamoni'],
    spouse: {
        id: 'munu',
        name: 'Munu Mitra',
        late: true
    },
    late: true
}, {
    id: 'jibon',
    name: 'Jibon Mitra',
    parent: 'kalipada'
}, {
    id: 'bapi',
    name: 'Bapi Mitra',
    parent: 'kalipada'
}, {
    id: 'tabbu',
    name: 'Tabbu Mitra',
    parent: 'kalipada'
}, {
    id: 'chobi',
    gender: 'Female',
    name: 'Chobi Mitra',
    parent: 'kalipada'
}, {
    id: 'rubi',
    gender: 'Female',
    name: 'Rubi Mitra',
    parent: 'kalipada'
}, {
    id: 'mamoni',
    gender: 'Female',
    name: 'Mamoni Mitra',
    parent: 'kalipada'
}, {
    id: 'kunjabihari',
    name: 'Kunja Bihari Mondal',
    parent: 'rajbihari',
    kids: ['balaram', 'amulya', 'lakkhi'],
    late: true
}, {
    id: 'balaram',
    name: 'Balaram Mondal',
    parent: 'kunjabihari',
    late: true
}, {
    id: 'lakkhi',
    name: 'Lakkhi Mondal',
    parent: 'kunjabihari',
    late: true
}, {
    id: 'rajbihari',
    name: 'Raj Bihari Mondal',
    parent: 'binodbihari',
    kids: ['kunjabihari'],
    late: true
}, {
    id: 'binodbihari',
    name: 'Binod Bihari Mondal',
    kids: ['rajbihari'],
    late: true
}, {
    id: 'prafulla',
    name: 'Prafulla Kar',
    kids: ['pradip', 'runu', 'jhunu', 'satyajit'],
    spouse: {
        id: 'jyotshna',
        name: 'Jyotshna Kar',
        parent: 'amulya'
    },
    life: 'Assam'
}, {
    id: 'pradip',
    name: 'Pradip Kar',
    parent: 'prafulla'
}, {
    id: 'runu',
    gender: 'Female',
    name: 'Runu',
    parent: 'prafulla'
}, {
    id: 'jhunu',
    gender: 'Female',
    name: 'Jhunu',
    parent: 'prafulla'
}, {
    id: 'satyajit',
    name: 'Satyajit Kar',
    nickname: 'Bacchu',
    parent: 'prafulla'
}, {
    id: 'biswanath',
    name: 'Biswanath Singha',
    parent: 'kamala',
    kids: ['bikram', 'hasi'],
    spouse: {
        id: 'santana',
        name: 'Santana Singha'
    }
}, {
    id: 'bikram',
    name: 'Bikram Singha',
    nickname: 'Bubai',
    parent: 'biswanath',
    kids: ['shreyashi', 'tanisha'],
    spouse: {
        id: 'mousona',
        name: 'Mousona Singha'
    }
}, {
    id: 'shreyashi',
    gender: 'Female',
    name: 'Shreyashi Singha',
    nickname: 'Boni',
    parent: 'bikram'
}, {
    id: 'tanisha',
    gender: 'Female',
    name: 'Tanisha Singha',
    nickname: 'Jayati',
    parent: 'bikram'
}, {
    id: 'baban',
    name: 'Baban Karmakar',
    spouse: {
        id: 'hasi',
        name: 'Hasi Karmakar',
        parent: 'biswanath'
    }
}, {
    id: 'dilip',
    name: 'Dilip Das',
    kids: ['pinki', 'tusi', 'amit'],
    spouse: {
        id: 'doli',
        name: 'Doli Das',
        parent: 'kamala'
    }
}, {
    id: 'raja',
    name: 'Raja Sarkar',
    kids: ['rittika', 'priyankshu'],
    spouse: {
        id: 'pinki',
        name: 'Pinki Sarkar',
        parent: 'dilip'
    }
}, {
    id: 'rittika',
    gender: 'Female',
    name: 'Rittika Sarkar',
    nickname: 'Gungun',
    parent: 'raja'
}, {
    id: 'priyankshu',
    name: 'Priyankshu Sarkar',
    nickname: 'Shreyan',
    parent: 'raja'
}, {
    id: 'subhamay',
    name: 'Subhamay Dutta',
    nickname: 'Appai',
    kids: ['sounak', 'sunvi'],
    spouse: {
        id: 'tusi',
        name: 'Tusi Dutta',
        parent: 'dilip'
    }
}, {
    id: 'sounak',
    name: "Sounak Dutta",
    nickname: "Ayan",
    parent: "subhamay",
    life: "Student"
}, {
    id: 'sunvi',
    gender: "Female",
    name: "Sunvi Dutta",
    nickname: "Rai",
    parent: "subhamay",
    life: "Student"
}, {
    id: 'amit',
    name: 'Amit Das',
    parent: 'dilip',
    kids: ['samriddhi'],
    spouse: {
        id: 'gouri',
        name: 'Gouri Das'
    }
}, {
    gender: 'Female',
    id: 'samriddhi',
    name: 'Samriddhi Das',
    nickname: 'Gini',
    parent: 'amit'
}, {
    id: 'biswanathmaitra',
    name: 'Biswanath Maitra',
    nickname: 'Pradip',
    kids: ['siddhartha', 'rahul'],
    spouse: {
        id: 'sandhya',
        name: 'Sandhya Maitra',
        parent: 'kamala'
    }
}, {
    id: 'siddhartha',
    name: 'Siddhartha Maitra',
    nickname: 'Pappa',
    parent: 'biswanathmaitra',
    kids: ['pappaboy'], // TODO: there's a boy
    spouse: {
        id: 'lovely',
        name: 'Lovely Maitra'
    }
}, {
    id: 'pappaboy',
    name: 'Unknown',
    parent: 'siddhartha',
}, {
    id: 'rahul',
    name: 'Rahul Maitra',
    nickname: 'Appu',
    parent: 'biswanathmaitra',
    spouse: {
        id: 'debjani',
        name: 'Debjani Mahapatra'
    }
}, {
    id: 'sushanta',
    name: 'Sushanta Singha',
    parent: 'kamala',
    kids: ['tultuli', 'prasenjit', 'ujjal'],
    spouse: {
        id: 'jogumaya',
        name: 'Jogumaya Singha',
        nickname: 'Shikha'
    }
}, {
    id: 'tultuli',
    name: 'Tultuli',
    parent: 'sushanta'
}, {
    id: 'prasenjit',
    name: 'Prasenjit Singha',
    nickname: 'Chotka',
    parent: 'sushanta'
}, {
    id: 'ujjal',
    name: 'Ujjal Singha',
    nickname: 'Kalu',
    parent: 'sushanta'
}, {
    id: 'gouranga',
    name: 'Gouranga Sarkar',
    kids: ['mona', 'sujata'],
    spouse: {
        id: 'swarna',
        name: 'Swarna Sarkar',
        parent: 'harinanda'
    }
}, {
    id: 'mona',
    name: 'Sajal Sarkar',
    nickname: 'Mona',
    parent: 'gouranga',
    late: true
},
{
    id: 'sandeepsharma',
    name: 'Sandeep Deb Sharma',
    nickname: 'Raja',
    kids: ['shan', 'smriti'],
    spouse: {
        id: 'sujata',
        name: 'Sujata Deb Sharma',
        parent: 'gouranga'
    }
}, {
    id: 'shan',
    name: 'Shan Deb Sharma',
    parent: 'sujata'
}, {
    id: 'smriti',
    gender: 'Female',
    name: 'Smriti Deb Sharma',
    parent: 'sujata'
},
{
    id: 'nidhir',
    name: 'Nidhir Mondal',
    kids: ['rina'],
    spouse: {
        id: 'tara',
        name: 'Tara Mondal',
        parent: 'harinanda'
    }
}, {
    id: 'rana',
    name: 'Rana Das',
    spouse: {
        id: 'rina',
        name: 'Rina Das',
        nickname: 'Nipa',
        parent: 'nidhir'
    }
}, {
    id: 'akhil',
    name: 'Akhil Biswas',
    parent: 'harinanda',
    kids: ['sanu'],
    spouse: {
        id: 'anita',
        name: 'Anita Biswas'
    },
    life: 'Akhil Pan Ghar'
}, {
    id: 'sanu',
    name: 'Sanu Biswas',
    nickname: 'Rono',
    parent: 'akhil'
}, {
    id: 'uttam',
    name: 'Uttam Biswas',
    parent: 'harinanda',
    kids: ['tanu', 'ritu'],
    spouse: {
        id: 'tithi',
        name: 'Tithi Biswas'
    }
}, {
    id: 'tanu',
    name: 'Tanmoy Biswas',
    nickname: 'Tanu',
    parent: 'uttam'
}, {
    id: 'ritu',
    gender: 'Female',
    name: 'Sneha Biswas',
    nickname: 'Ritu',
    parent: 'uttam'
}, {
    id: 'goutam',
    name: 'Goutam Biswas',
    parent: 'harinanda',
    kids: ['goutamboy'],
    spouse: {
        id: 'pampa',
        name: 'Pampa Biswas'
    }
}, {
    id: 'goutamboy',
    name: 'Unknown',
    parent: 'goutam',
}, {
    id: 'bhupal',
    name: 'Bhupal Kanti Bose',
    nickname: 'Bhepu',
    parent: 'satish',
    kids: ['anamika'],
    spouse: {
        id: 'chitra',
        name: 'Chitra Bose',
        parent: 'samarendu'
    }
}, {
    id: 'tushar',
    name: 'Tushar Kanti Bose',
    parent: 'satish',
    nickname: 'Nono',
    kids: ['tanmoy'],
    spouse: {
        id: 'manjubose',
        name: 'Manju Bose'
    }
}, {
    id: 'tanmoy',
    name: 'Tanmoy Bose',
    nickname: 'Bhanchu',
    parent: 'tushar',
    kids: ['tirtha'],
    spouse: {
        id: 'shilpi',
        name: 'Shilpi Bose'
    }
}, {
    id: 'tirtha',
    name: 'Tirthankar Bose',
    parent: 'tanmoy',
    nickname: 'Guddu'
}, {
    id: 'ujjalpaul',
    name: 'Ujjal Paul',
    parent: 'swapanpaul',
    nickname: 'Laltu',
    spouse: {
        id: 'priya',
        name: 'Priya Debnath',
    }
}, {
    id: 'satish',
    name: 'Satish Chandra Bose',
    kids: ['nirmalbose', 'gopalbose', 'nepalbose', 'malati', 'bhupal', 'arati', 'poli', 'suchitra', 'tushar', 'manju'],
    spouse: {
        id: 'gita',
        name: 'Gita Rani Bose',
        life: "Expired.2003",
        late: true
    },
    late: true
}, {
    id: 'dhiren',
    name: 'Dhiren Nandi',
    nickname: 'Haru',
    kids: ['avik'],
    spouse: {
        id: 'manju',
        name: 'Manju Nandi',
        nickname: 'Buriya, Kutti Pisi',
        parent: 'satish'
    },
    late: true
}, {
    id: 'avik',
    name: 'Avik Nandi',
    parent: 'dhiren'
}, {
    id: 'swapanpaul',
    name: 'Swapan Paul',
    kids: ['ujjalpaul'],
    spouse: {
        id: 'suchitra',
        name: 'Suchitra Paul',
        nickname: 'Babli, Bai Pisi',
        parent: 'satish'
    }
}, {
    id: 'sunildas',
    name: 'Sunil Das',
    kids: ['tumpa', 'potan', 'anuradha', 'supriyo'],
    spouse: {
        id: 'poli',
        name: 'Poli Das',
        parent: 'satish'
    }
}, {
    id: 'supriyo',
    name: 'Supriyo Das',
    nickname: "Bhutu",
    kids: ['diya'],
    parent: 'sunildas',
    spouse: {
        id: 'padma',
        name: 'Padma Das',
    }
}, {
    gender: 'Female',
    id: 'diya',
    name: 'Diya Das',
    parent: 'supriyo'
}, {
    id: 'ajay',
    name: 'Ajay Chakraborty',
    kids: ['anirban'],
    spouse: {
        id: 'tumpa',
        name: 'Tumpa Chakraborty',
        parent: 'sunildas'
    }
}, {
    id: 'sukanto',
    name: 'Sukanto Mallick',
    kids: ['anurag'],
    spouse: {
        id: 'anuradha',
        name: 'Anuradha Mallick',
        nickname: 'Tuli',
        parent: 'sunildas'
    }
}, {
    id: 'anurag',
    name: 'Anurag Mallick',
    nickname: 'Nadu',
    parent: 'sukanto'
}, {
    id: 'pinku',
    name: 'Pinku',
    nickname: 'Pinku',
    kids: ['bura'],
    spouse: {
        id: 'potan',
        name: 'Potan',
        parent: 'sunildas',
    }
}, {
    id: 'bura',
    name: 'Bura',
    nickname: 'Bura',
    parent: 'pinku'
}, {
    id: 'anirban',
    name: 'Anirban Chakroborty',
    nickname: 'Bumba',
    parent: 'ajay'
}, {
    id: 'malati',
    name: 'Malati Bose',
    parent: 'satish',
    late: true
}, {
    id: 'swapan',
    name: 'Swapan Biswas',
    kids: ['koushik', 'moumita'],
    spouse: {
        id: 'arati',
        name: 'Arati Biswas',
        parent: 'satish'
    }
}, {
    id: 'koushik',
    name: 'Koushik Biswas',
    parent: 'swapan',
    life: 'Married, Father'
}, {
    id: 'joy',
    name: 'Joy',
    kids: ['jhilik'],
    spouse: {
        id: 'moumita',
        name: 'Moumita',
        parent: 'swapan'
    }
}, {
    gender: 'Female',
    id: 'jhilik',
    name: 'Jhilik',
    parent: 'joy'
}, {
    id: 'nirmalbose',
    name: 'Nirmal Kumar Bose',
    parent: 'satish',
    late: true
}, {
    id: 'gopalbose',
    name: 'Gopal Bose',
    parent: 'satish',
    kids: ['sathibose', 'arundhati', 'koushikbose'],
    spouse: {
        id: 'sumitra',
        name: 'Sumitra Bose'
    },
    late: true
}, {
    gender: 'Female',
    id: 'sathibose',
    name: 'Sathi Bose',
    parent: 'gopalbose',
    life: 'Married, Mother'
}, {
    id: 'koushikbose',
    name: 'Koushik Bose',
    parent: 'gopalbose',
    life: 'Married'
}, {
    id: 'nihar',
    name: 'Nihar Kanti Nath',
    spouse: {
        id: 'arundhati',
        name: 'Arundhati Nath',
        parent: 'gopalbose'
    },
    life: 'Father'
}, {
    id: 'nepalbose',
    name: 'Nepal Bose',
    parent: 'satish',
    life: "Expired.18yo",
    late: true
}, {
    id: 'samarendu',
    name: 'Samarendu Chandra Roy',
    kids: ['chitra', 'jui', 'tapash'],
    spouse: {
        id: 'niyoti',
        name: 'Niyoti Roy',
        late: true
    },
    late: true
}, {
    id: 'tapash',
    name: 'Tapash Roy',
    parent: 'samarendu',
    kids: ['saswata'],
    spouse: {
        id: 'hema',
        name: 'Hema Roy'
    }
}, {
    id: 'saswata',
    name: 'Saswata Roy',
    nickname: 'Rick',
    parent: 'tapash'
}, {
    id: 'chirantan',
    name: 'Chirantan Sarkar',
    nickname: 'Khokon',
    kids: ['sayantan'],
    spouse: {
        id: 'jui',
        name: 'Jui Sarkar',
        parent: 'samarendu'
    }
}, {
    id: 'sayantan',
    name: 'Sayantan Sarkar',
    nickname: 'Babai',
    parent: 'chirantan'
}];

const checkId = (() => {
    const _ids = new Set();
    let alertUser = () => {
        setTimeout(() => alert('Duplicate IDs found.\nCheck logs for details.'), 500);
    };
    return (id) => {
        if( _ids.has(id) ) {
            console.error('Duplicate ID: ' + id);
            alertUser();
            alertUser = () => {};
        } else {
            _ids.add(id);
        }
    }
})();

const family = {};
const spouses = {};
const nameIndex = [];

const indexIdName = (() => {
    const isMatch = (query, property) => query.test(property);
    const bothMatches = (name, nickname) => {
        return (query) => isMatch(query, name) || isMatch(query, nickname);
    };
    const onlyMatches = (name) => {
        return (query) => isMatch(query, name);
    };

    return (self) => {
        checkId(self.id);
    
        const name = self.name.toLowerCase();
        const nickname = self.nickname?.toLowerCase();
    
        nameIndex.push({
            check: nickname ? bothMatches(name, nickname) : onlyMatches(name),
            person: self
        });
    }
})();

(function createIndexes() {
    people.forEach((person) => {
        indexIdName(person);
        family[person.id] = person;
        if( person.spouse?.id ) {
            spouses[person.spouse.id] = person.id;
            indexIdName(person.spouse);
        }
    });
})();

var data = {
    byId: (id) => id && (family[id] || (spouses[id] && family[spouses[id]])),
    trueSelf: (id) => family[id] ? family[id] : data.byId(id).spouse,
    byName: (query) => {
        query = new RegExp(query.toLowerCase().replace(/\s+/, ".+"), "i");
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

    const colorForId = (id) => {
        let hash = 0;
        for (let i = 0; i < id.length; i++) {
            hash = ((hash << 5) - hash) + id.charCodeAt(i);
            hash |= 0;
        }
        const hue = Math.abs(hash) % 360;
        const sat = 32 + (Math.abs(hash >> 8) % 19);
        const light = 30 + (Math.abs(hash >> 16) % 16);
        return `hsl(${hue}, ${sat}%, ${light}%)`;
    };

    const doCommons = (self) => {
        self.color = colorForId(self.id);
        self.image = `db/images/${self.id}.jpg`;

        if( self.late ) {
            if( !self.life ) self.life = "Expired";
            else if( !/Exp/i.test(self.life) && !/\d{4}-\d{2,4}/.test(self.life) ) self.life += ", Expired";
        }

        if( !data.byId(self.parent) ) {
            self.parent = '';
        }
    }

    const flipGender = { Male: 'Female', Female: 'Male' };
    people.forEach((self) => {

        // self
        self.kids = self.kids?.filter(kid => !!data.byId(kid)) || [];
        self.kidCount = self.kids.length;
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
