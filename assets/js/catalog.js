const BRAND_NAMES = new Map([
    ["기아", "Kia"],
    ["현대", "Hyundai"],
    ["르노코리아(삼성)", "Renault Korea"],
    ["르노코리아", "Renault Korea"],
    ["르노삼성", "Renault Samsung"],
    ["제네시스", "Genesis"],
    ["쌍용", "SsangYong"],
    ["KG모빌리티", "KG Mobility"],
    ["벤츠", "Mercedes-Benz"],
    ["메르세데스-벤츠", "Mercedes-Benz"],
    ["BMW", "BMW"],
    ["아우디", "Audi"],
    ["폭스바겐", "Volkswagen"],
    ["볼보", "Volvo"],
    ["토요타", "Toyota"],
    ["렉서스", "Lexus"],
    ["혼다", "Honda"],
    ["닛산", "Nissan"],
    ["테슬라", "Tesla"],
    ["포르쉐", "Porsche"],
    ["페라리", "Ferrari"],
    ["람보르기니", "Lamborghini"],
    ["마세라티", "Maserati"],
    ["지프", "Jeep"],
    ["포드", "Ford"],
    ["쉐보레", "Chevrolet"],
    ["캐딜락", "Cadillac"],
    ["링컨", "Lincoln"],
    ["미니", "MINI"],
    ["스마트", "smart"],
    ["푸조", "Peugeot"],
    ["시트로엥", "Citroen"],
    ["재규어", "Jaguar"],
    ["랜드로버", "Land Rover"],
    ["미쓰비시", "Mitsubishi"],
    ["스바루", "Subaru"],
    ["인피니티", "Infiniti"],
    ["폴스타", "Polestar"],
    ["르노", "Renault"],
    ["다치아", "Dacia"],
    ["알파로메오", "Alfa Romeo"],
    ["아스톤마틴", "Aston Martin"],
    ["벤틀리", "Bentley"],
    ["롤스로이스", "Rolls-Royce"],
    ["맥라렌", "McLaren"],
    ["BYD", "BYD"]
]);

const BODY_STYLE_NAMES = new Map([
    ["세단", "Sedan"],
    ["SUV", "SUV"],
    ["RV", "SUV"],
    ["해치백", "Hatchback"],
    ["쿠페", "Coupe"],
    ["왜건", "Wagon"],
    ["밴", "Van"],
    ["미니밴", "Minivan"],
    ["컨버터블", "Convertible"],
    ["픽업", "Pickup"],
    ["크로스오버", "Crossover"]
]);

const BODY_PATTERNS = [
    {
        style: "SUV",
        patterns: [
            "스포티지", "투싼", "싼타페", "팰리세이드", "니로", "셀토스", "쏘렌토",
            "모하비", "코나", "GV", "XC", "X3", "X5", "X6", "X7", "Q3", "Q5",
            "Q7", "GLC", "GLE", "RAV", "CR-V", "필랑트", "그랑 콜레오스", "XM3"
        ]
    },
    {
        style: "Sedan",
        patterns: [
            "그랜저", "K5", "K7", "K8", "소나타", "아반떼", "G80", "G90",
            "3시리즈", "5시리즈", "7시리즈", "C클래스", "E클래스", "S클래스",
            "A4", "A6", "A8", "ES", "LS"
        ]
    },
    {
        style: "Van",
        patterns: ["카니발", "스타리아", "스타렉스", "쏠라티", "카운티"]
    },
    {
        style: "Hatchback",
        patterns: ["모닝", "레이", "벨로스터", "볼트", "아이오닉"]
    },
    {
        style: "Coupe",
        patterns: ["스팅어", "제네시스 쿠페", "그랜저 쿠페", "911", "AMG GT"]
    }
];

export function getEnglishBrand(manufacturer) {
    const name = String(manufacturer || "").trim();
    return BRAND_NAMES.get(name) || BRAND_NAMES.get(name.replace(/\s+/g, "")) || name;
}

export function getBodyStyle(car) {
    const rawValue = String(
        car.bodyStyle ||
        car.BodyType ||
        car.BodyName ||
        car.Body ||
        car.bodyType ||
        car.bodyName ||
        ""
    ).trim();

    if (rawValue) {
        return BODY_STYLE_NAMES.get(rawValue) || rawValue;
    }

    const model = `${car.Model || ""} ${car.Badge || ""}`.trim();
    const match = BODY_PATTERNS.find(({ patterns }) =>
        patterns.some((pattern) => model.toLocaleLowerCase().includes(pattern.toLocaleLowerCase()))
    );
    return match?.style || "";
}

export async function loadCarBodyStyles(cars) {
    const pendingCars = cars.filter((car) => !getBodyStyle(car));

    await Promise.all(pendingCars.map(async (car) => {
        try {
            const response = await fetch(`https://api.encar.com/v1/readside/vehicle/${encodeURIComponent(car.Id)}`);
            if (!response.ok) {
                console.warn(`Body style unavailable for vehicle ${car.Id}: ${response.status}`);
                return;
            }

            const data = await response.json();
            const bodyStyle = String(data?.spec?.bodyName || "").trim();
            if (bodyStyle) car.bodyStyle = bodyStyle;
        } catch (error) {
            console.warn(`Could not load body style for vehicle ${car.Id}:`, error);
        }
    }));
}
