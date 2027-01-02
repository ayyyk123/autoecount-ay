/* js/01-core.js — 기본 상수/전역 상태 + 핵심 유틸($, norm, num, ymd, 엑셀 파서, 거래처·품목 해석)
   구 index.html 인라인 스크립트 L1~L438 (실행 순서 유지용 파일) */
const SALES_HEADERS=['일자','순번','거래처코드','거래처명','출하창고','거래유형','통화','환율','품목코드','품목명','규격','수량','단가','외화금액','공급가액','부가세','적요','생산전표생성'];
const CASH_HEADERS=['일자','순번','돈들어온 계좌코드','계정코드(대변)','거래처','거래처명','금액','수수료','적요명'];
const LEARNED_VAT_RULES={'(에이제트)착한주름':'included','STR':'included','강릉바코드':'included','글루미아이즈':'included','까스통(가스통)':'included','남자다잉':'included','넘버세븐':'included','녹트':'included','대전바코드':'included','더로엘':'included','도로시2':'included','루반트':'included','르멘느':'included','르블랑':'included','마이클로드':'included','멜팅브라운':'included','모더니즘':'included','미스터네이비':'included','믹스이천':'included','바띠소띠':'included','베이지온유구로디지털단지':'included','보다':'included','부산대코튼':'included','부산미꼬장':'included','부평아델':'included','빛날':'included','서면파브로(오늘)':'included','엔젤샵':'included','연신내걸':'included','옷미녀':'included','우모르':'included','월화수옷장(비디컴퍼니)':'included','웨어투웨어':'included','유월드':'included','유토피아':'included','의정부더마티니':'included','일반-YAPI':'included','일반-광주벨리':'included','일반-남포써니':'included','일반-목동고고':'included','일반-사사':'included','일반-서윤':'included','일반-이어르':'included','일반-제주캄톤':'included','일반-차원ck':'included','일반-캐슬/NOIA':'included','일반-퍼플':'included','일반거래처':'included','저스트루트':'included','제이코코러브':'included','지니슬로우':'included','카일라상상미':'included','코니트':'included','코코마랑':'included','쿼터(엠코퍼레이션)':'included','클로데이':'included','티에스스튜디오':'included','티제이':'included','포인트룩':'included','프린세스':'included','하우온':'included','훈트':'included'};


const DEFAULT_BIZ_REG_REQUEST_EXCLUSIONS=[{"code":"1000000029","name":"맨즈셀렉"},{"code":"1000000034","name":"슈아이-빅사이즈"},{"code":"1000000059","name":"일반거래처"},{"code":"1000000066","name":"에포드 브랜드"},{"code":"1000000082","name":"경성대슈트룸(+구스)"},{"code":"10000001000","name":"S11-더멋"},{"code":"10000001001","name":"S11-벨루스"},{"code":"10000001002","name":"S11-버니로우"},{"code":"10000001003","name":"S11-더클립"},{"code":"10000001004","name":"S11-라룸"},{"code":"10000001005","name":"S11-인챈트미"},{"code":"10000001006","name":"S11-르헤르"},{"code":"10000001007","name":"S11-라띠모어"},{"code":"10000001008","name":"S11-소녀레시피"},{"code":"10000001009","name":"S11-모엣"},{"code":"10000001010","name":"S11-슈가걸"},{"code":"10000001011","name":"S11-제이앤로"},{"code":"10000001012","name":"S11-디스코살롱"},{"code":"10000001013","name":"S11-빈블"},{"code":"10000001014","name":"S11-달리호텔"},{"code":"10000001015","name":"S11-샌프룩"},{"code":"10000001016","name":"S11-만다린트리"},{"code":"10000001017","name":"S11-단미프로젝트"},{"code":"10000001018","name":"S11-미닝아웃"},{"code":"10000001019","name":"S11-잇수다"},{"code":"10000001020","name":"S11-러빈위드"},{"code":"10000001021","name":"S11-나이브실루엣"},{"code":"10000001022","name":"S11-앤드오브"},{"code":"10000001023","name":"S11-에이티즈서울"},{"code":"10000001024","name":"S11-로빈유"},{"code":"10000001025","name":"S11-광주로고"},{"code":"10000001026","name":"S11-심플이즈베스트"},{"code":"10000001027","name":"S11-위드후이린"},{"code":"10000001028","name":"S11-하이클래식"},{"code":"10000001029","name":"S11-룩스유"},{"code":"10000001030","name":"S11-벨류스"},{"code":"10000001031","name":"S11-1월8일"},{"code":"10000001032","name":"S11-피키피키샵"},{"code":"10000001033","name":"S11-로아시스"},{"code":"10000001034","name":"S11-니까"},{"code":"10000001035","name":"S11-벨라데이"},{"code":"10000001036","name":"S11-어베인"},{"code":"10000001037","name":"S12-제이탐탐"},{"code":"10000001038","name":"S12-리즈러버"},{"code":"10000001039","name":"S12-언블랭크"},{"code":"10000001040","name":"S1-원더원더"},{"code":"10000001041","name":"S1-오브던"},{"code":"10000001042","name":"S1-가나다란"},{"code":"10000001043","name":"S1-크러시제이"},{"code":"10000001044","name":"S1-니아룸"},{"code":"10000001045","name":"S1-린다샵"},{"code":"10000001046","name":"S1-멜로우어썸"},{"code":"10000001047","name":"S1-에이딘에이블"},{"code":"10000001048","name":"S1-원주에이트"},{"code":"10000001049","name":"S1-이쁜걸"},{"code":"10000001050","name":"S1-프롬데이원"},{"code":"10000001051","name":"S1-데얼쉬이즈"},{"code":"10000001052","name":"S1-디스코살롱"},{"code":"10000001053","name":"S1-메이룸"},{"code":"10000001054","name":"S1-위드니노"},{"code":"10000001055","name":"S1-유랜"},{"code":"10000001056","name":"S1-모어라운드"},{"code":"10000001057","name":"S1-메이비베이비"},{"code":"10000001058","name":"S1-나이브실루엣"},{"code":"10000001059","name":"S1-프릴리"},{"code":"10000001060","name":"S1-룩스유"},{"code":"10000001061","name":"S1-빈블"},{"code":"10000001062","name":"S1-에오브"},{"code":"10000001063","name":"S1-만다린트리"},{"code":"10000001064","name":"S1-샌프룩"},{"code":"10000001065","name":"S1-뉴모즈"},{"code":"10000001066","name":"S1-미닝아웃"},{"code":"10000001067","name":"S1-데이인"},{"code":"10000001068","name":"S1-프렌치오브"},{"code":"10000001069","name":"S1-언더라임"},{"code":"10000001070","name":"S1-어나더오브젝트"},{"code":"10000001071","name":"S10-모어핏"},{"code":"10000001072","name":"S1-언니가간다"},{"code":"10000001073","name":"S1-우난"},{"code":"10000001074","name":"S1-라클로에"},{"code":"10000001075","name":"S1-트로브"},{"code":"10000001076","name":"S1-핑크시슬리"},{"code":"10000001077","name":"S1-미엔느"},{"code":"10000001078","name":"S1-키메라제이"},{"code":"10000001079","name":"S1-언블랭크"},{"code":"10000001080","name":"S1-내츄럴모먼트"},{"code":"10000001081","name":"S1-프롬뮤즈"},{"code":"10000001082","name":"S1-클루니드"},{"code":"10000001083","name":"S1-유어제이"},{"code":"10000001084","name":"S1-리미즈"},{"code":"10000001085","name":"S1-톤오어"},{"code":"10000001086","name":"S1-플랫퍼"},{"code":"10000001087","name":"S1-위드후이린"},{"code":"10000001088","name":"S1-광주르네"},{"code":"10000001089","name":"S1-라이트미"},{"code":"10000001090","name":"S1-블랙모니카"},{"code":"10000001091","name":"S1-드레스코드"},{"code":"10000001092","name":"S1-슬로우리스트"},{"code":"10000001093","name":"S1-광주로고"},{"code":"10000001094","name":"S1-앤드오브"},{"code":"10000001095","name":"S1-블림핏"},{"code":"10000001096","name":"S1-유어아운스퀘어"},{"code":"10000001097","name":"S1-보통의날"},{"code":"10000001098","name":"S1-엔클로젯"},{"code":"10000001099","name":"S1-더블유비"},{"code":"10000001100","name":"S1-주미엔느"},{"code":"10000001101","name":"S1-제이페이지"},{"code":"10000001102","name":"S1-더핑크"},{"code":"10000001103","name":"S1-믹스비"},{"code":"10000001104","name":"S1-악녀일기"},{"code":"10000001105","name":"S1-본지샵"},{"code":"10000001107","name":"S1-벨라데이"},{"code":"10000001108","name":"S1-브이루아"},{"code":"10000001109","name":"S1-파크룸"},{"code":"10000001110","name":"S1-더멋"},{"code":"10000001111","name":"S1-르헤르"},{"code":"10000001112","name":"S1-라룸"},{"code":"10000001113","name":"S1-스테디샵"},{"code":"10000001114","name":"S1-쇼블랑"},{"code":"10000001115","name":"S1-제이블린"},{"code":"10000001116","name":"S1-로아시스"},{"code":"10000001117","name":"S1-일레븐메이"},{"code":"10000001118","name":"S1-데일리앤"},{"code":"10000001119","name":"S1-피키피키샵"},{"code":"10000001120","name":"S1-휴지마켓"},{"code":"10000001121","name":"S1-리얼코코"},{"code":"10000001122","name":"S1-잇수다"},{"code":"10000001123","name":"S1-벨류스"},{"code":"10000001124","name":"S1-니디즘"},{"code":"10000001125","name":"S1-예낭낭"},{"code":"10000001126","name":"S1-바잇더불렛"},{"code":"10000001127","name":"S1-더블콩"},{"code":"10000001128","name":"S1-조이조이"},{"code":"10000001129","name":"S1-니스휴"},{"code":"10000001130","name":"S1-언버티"},{"code":"10000001140","name":"S2-오큐페"},{"code":"10000001141","name":"S2-드까"},{"code":"10000001142","name":"S2-앤티즈"},{"code":"10000001143","name":"S2-리썸데이"},{"code":"10000001144","name":"S2-데이로제"},{"code":"10000001145","name":"S2-위드마리"},{"code":"10000001146","name":"S2-잇츠밤비"},{"code":"10000001147","name":"S2-온유어리"},{"code":"10000001148","name":"S2-마드제이"},{"code":"10000001150","name":"S2-투이어즈"},{"code":"10000001159","name":"S3-라걸"},{"code":"10000001160","name":"S3-커플넘버원"},{"code":"10000001161","name":"S2-어거스트바이안"},{"code":"10000001162","name":"S3-미니포에"},{"code":"1000000151","name":"스타일맨[링크샵]"},{"code":"1000000194","name":"크러쉬(링크샵)"},{"code":"1000000213","name":"치트키[링크샵]"},{"code":"1000000400","name":"남평화-매장거래처(임시)"},{"code":"1000000850","name":"신상마켓(디테일)"},{"code":"1000000742","name":"DDP(쇼룸)"},{"code":"1000000901","name":"S10-토마토팩토리"},{"code":"1000000902","name":"S10-바잇더불렛"},{"code":"1000000903","name":"S10-클루니드"},{"code":"1000000904","name":"S10-보통의날"},{"code":"1000000905","name":"S10-아담블링"},{"code":"1000000906","name":"S10-아리마"},{"code":"1000000907","name":"S10-예낭낭"},{"code":"1000000908","name":"S10-비인"},{"code":"1000000910","name":"S10-유어제이"},{"code":"1000000911","name":"S10-리미즈"},{"code":"1000000913","name":"S10-톤오어"},{"code":"1000000914","name":"S10-플랫퍼"},{"code":"1000000915","name":"S10-온오프"},{"code":"1000000916","name":"S10-블랙모니카"},{"code":"1000000917","name":"S10-드레스코드"},{"code":"1000000918","name":"S10-에이업(리즈비커밍)"},{"code":"1000000919","name":"S10-우원"},{"code":"1000000920","name":"S10-루킨"},{"code":"1000000921","name":"S10-코코블랑"},{"code":"1000000922","name":"S10-더블콩"},{"code":"1000000923","name":"S10-이너니티"},{"code":"1000000924","name":"S10-가나다란"},{"code":"1000000925","name":"S10-멜로우어썸"},{"code":"1000000926","name":"S10-크러시제이"},{"code":"1000000927","name":"S10-패션풀"},{"code":"1000000928","name":"S10-린다샵"},{"code":"1000000929","name":"S10-러브썸원"},{"code":"1000000930","name":"S10-언니가간다"},{"code":"1000000931","name":"S10-우난"},{"code":"1000000932","name":"S10-라클로에"},{"code":"1000000933","name":"S10-이퀄"},{"code":"1000000934","name":"S10-핑크시슬리"},{"code":"1000000935","name":"S10-리얼코코"},{"code":"1000000936","name":"S10-휴지마켓"},{"code":"1000000937","name":"S10-스테디샵"},{"code":"1000000938","name":"S10-데일리앤"},{"code":"1000000939","name":"S10-리틀마켓"},{"code":"1000000940","name":"S10-일레븐메이"},{"code":"1000000941","name":"S10-제이블린"},{"code":"1000000942","name":"S10-쇼블랑"},{"code":"1000000943","name":"S10-꼰미고"},{"code":"1000000944","name":"S10-데이로제"},{"code":"1000000945","name":"S10-위드마리"},{"code":"1000000946","name":"S10-데이빈"},{"code":"1000000947","name":"S10-그린블로썸"},{"code":"1000000948","name":"S10-미니포에"},{"code":"1000000949","name":"S10-조이조이"},{"code":"1000000950","name":"S10-이쁜걸"},{"code":"1000000951","name":"S10-프롬데이원"},{"code":"1000000952","name":"S10-데얼쉬이즈"},{"code":"1000000953","name":"S10-핫텐"},{"code":"1000000954","name":"S10-메이룸"},{"code":"1000000955","name":"S10-나크21"},{"code":"1000000956","name":"S10-10가트"},{"code":"1000000957","name":"S10-컬러위드클로젯"},{"code":"1000000958","name":"S10-미소706"},{"code":"1000000959","name":"S10-키메라제이"},{"code":"1000000960","name":"S10-크리시크"},{"code":"1000000961","name":"S10-보트먼트"},{"code":"1000000962","name":"S10-로몬"},{"code":"1000000963","name":"S10-데이인"},{"code":"1000000964","name":"S10-프렌치오브"},{"code":"1000000965","name":"S10-어나더오브젝트"},{"code":"1000000966","name":"S10-라라런드리"},{"code":"1000000967","name":"S10-그리니스튜디오"},{"code":"1000000968","name":"S10-블림핏"},{"code":"1000000969","name":"S10-유어아운스퀘어"},{"code":"1000000970","name":"S10-무드러브룸"},{"code":"1000000971","name":"S10-엔클로젯"},{"code":"1000000972","name":"S10-투이어즈"},{"code":"1000000973","name":"S10-파크룸"},{"code":"1000000974","name":"S10-피치모드"},{"code":"1000000977","name":"S10-더블유비"},{"code":"1000000978","name":"S10-주미엔느"},{"code":"1000000979","name":"S10-제이페이지"},{"code":"1000000980","name":"S10-더핑크"},{"code":"1000000981","name":"S10-믹스비"},{"code":"1000000982","name":"S10-유랜"},{"code":"1000000983","name":"S10-악녀일기"},{"code":"1000000984","name":"S10-본지샵"},{"code":"1000000985","name":"S10-바이영"},{"code":"1000000986","name":"S10-슈가파우더"},{"code":"1000000987","name":"S10-광주르네"},{"code":"1000000988","name":"S10-슬로우리스트"},{"code":"1000000989","name":"S10-블랑라벨"},{"code":"1000000990","name":"S11-미엔느"},{"code":"1000000991","name":"S11-하우투러브미"},{"code":"1000000992","name":"S11-트로브"},{"code":"1000000993","name":"S11-사토미라디오"},{"code":"1000000994","name":"S11-리썸데이"},{"code":"1000000995","name":"S11-바티아엘르"},{"code":"1000000996","name":"S11-모어라운드"},{"code":"1000000997","name":"S11-오브던"},{"code":"1000000998","name":"S11-니아룸"},{"code":"1000000999","name":"S11-디어바이미"},{"code":"2000000006","name":"MDO(사업자X)"},{"code":"2000000018","name":"밀리어네어(사업자X)"},{"code":"2000000028","name":"부평플렉스(사업자X)"},{"code":"2000000048","name":"운동장대박(사업자X)"},{"code":"2000000079","name":"링크샵-로단테"},{"code":"2000000106","name":"밀4/218(사업자X)"},{"code":"2000000145","name":"링크샵-T824"},{"code":"2000000155","name":"링크샵-러브하"},{"code":"2000000158","name":"룩북(사업자X)"},{"code":"2000000159","name":"링크샵-치유살롱"},{"code":"2000000166","name":"겐조(사업자X)"},{"code":"2000000175","name":"리브가(사업자X)"},{"code":"2000000176","name":"이대영록이네(사업자X)"},{"code":"2000000185","name":"하남나무(사업자X)"},{"code":"2000000200","name":"네오릭(사업자X)"},{"code":"2000000206","name":"링크샵-최신"},{"code":"2000000208","name":"링크샵-선정88"},{"code":"2000000209","name":"멜로디제이(사업자X)"},{"code":"2000000210","name":"데일리윙(사업자X)"},{"code":"2000000211","name":"플렉스몰(사업자X)"},{"code":"2000000213","name":"링크샵-ATF"},{"code":"2000000214","name":"링크샵-유리지아"},{"code":"2000000218","name":"링크샵-로픽"},{"code":"2000000219","name":"링크샵-주안유통"},{"code":"2000000220","name":"어겐비게인(사업자X)"},{"code":"2000000222","name":"설레팜팜(사업자X)"},{"code":"2000000223","name":"링크샵-스타일코"},{"code":"2000000256","name":"링크샵-진마켓"},{"code":"2000000301","name":"링크샵-헤일로샵"},{"code":"2000000367","name":"(주)스마트비즈-착한옷장"},{"code":"2000000392","name":"링크샵-뿌뿌네"},{"code":"2000000701","name":"링크샵-카도로"},{"code":"2000000754","name":"링크샵-SYCM"},{"code":"2000000224","name":"G&G유통(사업자X)"},{"code":"2000000255","name":"싸판(사업자X)"},{"code":"2000000456","name":"오오티디(일반)"},{"code":"1000000560","name":"마리맨즈(링크샵스)"}];
const DEFAULT_CONDITIONAL_BIZ_REG_EXCLUSIONS=[{"code":"1000000218","name":"1ST","jangkiName":""},{"code":"1000000223","name":"에스엔제이(SNJ)","jangkiName":"에스엔제이(SNJ)"},{"code":"1000000265","name":"사치","jangkiName":""},{"code":"1000000322","name":"황씨네옷장","jangkiName":""},{"code":"1000000456","name":"모어핏","jangkiName":""},{"code":"1000000457","name":"뮤트플레이","jangkiName":""},{"code":"1000000553","name":"라온핏","jangkiName":""},{"code":"1000000555","name":"바이심즈","jangkiName":""},{"code":"1000000600","name":"겐소","jangkiName":"겐소"},{"code":"1000000655","name":"투빙","jangkiName":""},{"code":"1000000674","name":"키메라제이","jangkiName":""},{"code":"1000000753","name":"리트샵","jangkiName":"리트샵"},{"code":"1000000756","name":"쇼핀","jangkiName":""},{"code":"1000000759","name":"가비진(바비팩토리)","jangkiName":""},{"code":"1000000780","name":"저스트원","jangkiName":""},{"code":"1000000781","name":"선데이이브닝","jangkiName":""},{"code":"1000000800","name":"위버멘즈","jangkiName":""},{"code":"1000000801","name":"레이브이든","jangkiName":""},{"code":"1000000806","name":"샬린","jangkiName":""},{"code":"1000000877","name":"미우블랑","jangkiName":"미우블랑"},{"code":"1000000889","name":"제이에이컴퍼니[더콤마]","jangkiName":""},{"code":"1000000900","name":"식스앤드(슬릿컴퍼니)","jangkiName":""},{"code":"2000000258","name":"울산코앤클로","jangkiName":"코앤클로"},{"code":"2000000385","name":"삼식이","jangkiName":""},{"code":"2000000396","name":"지금","jangkiName":""},{"code":"2000000400","name":"리베주","jangkiName":"더룸"},{"code":"2000000444","name":"부산마리맨즈","jangkiName":""},{"code":"2000000501","name":"반함언니","jangkiName":""},{"code":"2000000546","name":"블루베베","jangkiName":""},{"code":"2000000550","name":"광주모던","jangkiName":""},{"code":"2000000566","name":"천미리프롬심","jangkiName":""},{"code":"2000000582","name":"레씨","jangkiName":""},{"code":"2000000606","name":"럽뮤즈","jangkiName":""},{"code":"2000000661","name":"부산투엔티리치","jangkiName":""},{"code":"2000000663","name":"푸어시크","jangkiName":""},{"code":"2000000666","name":"아뜰리에파이","jangkiName":"아뜰리에파이"},{"code":"2000000670","name":"경남투썸","jangkiName":""},{"code":"2000000696","name":"아이좋은날","jangkiName":""},{"code":"2000000700","name":"맨즈셀렉터","jangkiName":""},{"code":"2000000702","name":"울엄마","jangkiName":""},{"code":"2000000706","name":"일산앵커","jangkiName":""},{"code":"2000000713","name":"나인킷츠","jangkiName":""},{"code":"2000000714","name":"릴리퍼트","jangkiName":""},{"code":"2000000721","name":"포인","jangkiName":""},{"code":"2000000730","name":"유얼마인드","jangkiName":""},{"code":"2000000742","name":"프롬이수","jangkiName":""},{"code":"2000000766","name":"데일리모어","jangkiName":""},{"code":"2000000769","name":"러블리엘키즈","jangkiName":""},{"code":"2000000799","name":"레시피2","jangkiName":"레시피2"},{"code":"2000000806","name":"횰릭","jangkiName":""},{"code":"2000000811","name":"야당엘티티","jangkiName":""},{"code":"2000000814","name":"광주이포잉","jangkiName":""},{"code":"2000000840","name":"무드제이","jangkiName":"무드제이"},{"code":"2000000842","name":"노셀코지","jangkiName":""},{"code":"2000000852","name":"경북딸기공주","jangkiName":""},{"code":"2000000855","name":"무드라벨(르엠마)","jangkiName":""},{"code":"2000000859","name":"코리안코스메틱언니","jangkiName":""},{"code":"2000000860","name":"브리에20","jangkiName":""},{"code":"2000000894","name":"부산르네시떼달팽이","jangkiName":""},{"code":"2000000945","name":"어베러데이","jangkiName":""},{"code":"2000000953","name":"MIK-SJJ","jangkiName":""},{"code":"2000000958","name":"경기코코","jangkiName":""},{"code":"2000000965","name":"보석상자","jangkiName":""},{"code":"2000000970","name":"울산페이지","jangkiName":""},{"code":"2000000977","name":"밍벨","jangkiName":""}];
const BIZ_REG_EXCLUDED_CODE_SET=new Set(DEFAULT_BIZ_REG_REQUEST_EXCLUSIONS.map(x=>norm(x.code)));
const BIZ_REG_EXCLUDED_NAME_SET=new Set(DEFAULT_BIZ_REG_REQUEST_EXCLUSIONS.map(x=>norm(x.name)));
let bizRegDynamicExclusions=new Map();
function isBizRegRequestExcluded(c){
  const code=norm(c?.code),name=norm(c?.name);
  if(BIZ_REG_EXCLUDED_CODE_SET.has(code)||BIZ_REG_EXCLUDED_NAME_SET.has(name))return true;
  for(const x of bizRegDynamicExclusions.values()){
    if((code&&norm(x.code)===code)||(name&&norm(x.name)===name))return true;
  }
  return false;
}
async function seedConditionalBizRegExclusionsV307(){
  if(!user)return;
  const flagRef=userCol('settings').doc('bizRegConditionalSeed_v307');
  const flag=await flagRef.get();
  if(flag.exists&&flag.data()?.done)return;

  for(let p=0;p<DEFAULT_CONDITIONAL_BIZ_REG_EXCLUSIONS.length;p+=350){
    const batch=db.batch();
    for(const x of DEFAULT_CONDITIONAL_BIZ_REG_EXCLUSIONS.slice(p,p+350)){
      const id=safeId(norm(x.code)||norm(x.name));
      const ref=userCol('bizRegRequestExclusions').doc(id);
      const snap=await ref.get();
      if(!snap.exists){
        batch.set(ref,{
          code:x.code||'',
          name:x.name||'',
          jangkiName:x.jangkiName||'',
          mode:'conditional',
          source:'사업자등록증 거래내역있을때만.xlsx',
          createdAt:firebase.firestore.FieldValue.serverTimestamp(),
          updatedAt:firebase.firestore.FieldValue.serverTimestamp()
        });
      }
    }
    await batch.commit();
  }
  await flagRef.set({
    done:true,
    count:DEFAULT_CONDITIONAL_BIZ_REG_EXCLUSIONS.length,
    updatedAt:firebase.firestore.FieldValue.serverTimestamp()
  },{merge:true});
}
async function loadBizRegDynamicExclusions(){
  if(!user){bizRegDynamicExclusions=new Map();return}
  const snap=await userCol('bizRegRequestExclusions').get();
  bizRegDynamicExclusions=new Map(snap.docs.map(d=>[d.id,{id:d.id,...d.data()}]));
  renderBizRegExclusionList();
}

let app=null,auth=null,db=null,user=null;
let cloud={ready:false,customers:[],customerMasterMeta:null,items:[],aliases:new Map(),customerAliases:new Map(),customerAuditDecisions:new Map(),customerPending:null,runtimeCustomers:[],vatRules:new Map(),customerMaps:{jangki:new Map(),ecount:new Map()},itemMap:new Map(),itemByCode:new Map(),itemNameToCodes:new Map()};
let state={salesRows:[],baseSalesRows:[],salesRowMeta:[],cashRows:[],cashReceiptRows:[],receiptValidation:null,settlementSummaries:[],generalCustomerRows:[],issues:[],vatPending:[],autoVatApplied:[],meta:{},parsed:null};
let currentReceiptConfirmations={};
let currentReceiptDraftDates={};
let currentReceiptDraftApprovals={};
let currentReceiptBulkDate='';
let currentBizRegConditionalReviews={};
let currentSampleConfirmations={};
let currentItemOneTimeAliases={}; // 현재 작업에서만 적용되는 품목 매칭
let currentItemOneTimeExclusions={}; // v4.48: 현재 작업의 개별 품목행(건별) 반영 제외
let generalActions=[],generalOpenings=[],generalTransactions=[],generalCustomerSettings=[],generalStartDate='20260907',hometaxPendingIssueMatches=[],hometaxLastImportStats=null;
// v4.38: 현금영수증 발급목록 날짜 펼침 상태를 재렌더 후에도 유지
let generalIssueOpenDaysState=null;
let generalIssueOpenMonthsState=null;
let activityLogs=[];
let cashCloseState={purchase:null,collection:null,purchaseRows:[],purchaseBankRows:[],purchaseMiscRows:[],collectionRows:[],purchaseTotal:0,cashPurchaseTotal:0,miscCashTotal:0,bankPurchaseTotal:0,collectionTotal:0,cashFloatDelta:0,purchaseDates:[],bankAdjustments:[],history:[],historyLoaded:false,comboUnits:[{label:'단위 A',amount:30000,qty:0},{label:'단위 B',amount:200000,qty:0}]};
let compareState={rows:[],loc:'all',mismatchOnly:true,mode:'',meta:{},specialOpen:false,manualExcluded:[],monthlyMerges:{}};
let monthlyMergePickRowId='';
let monthlyCompareHistory=[];
let shinsangDepositAliases=new Map();
let shinsangCompareHistory=[];
let shinsangCompareState={sales:[],deposits:[],rows:[],filter:'mismatch',search:'',meta:{},reviews:{}};
let shinsangHistoryOpenMonths=new Set();
const SHINSANG_COMPARE_MONTH_KEY='autoecount-ay-shinsang-compare-month-v1';
const SHINSANG_COMPARE_FILE_CHUNK=650000;
let taxCheckState={month:'',bizRegs:[],closed:[],notes:[]};
let taxGlobalNotes=[];
let taxPurchaseMasters=[];
let taxBookState={month:'',purchases:[],salesTax:0,salesCash:0};
let taxPurchaseFilter=localStorage.getItem('autoecount-ay-tax-purchase-filter-v1')||'all';
let taxPurchaseSearch=localStorage.getItem('autoecount-ay-tax-purchase-search-v1')||'';
let taxYearBooks=[];
let taxPrevSalesState={month:'',salesTax:0,salesCash:0,purchaseTotal:0,purchaseEditable:false};
const AR_LAST_WEEK_KEY='autoecount-ay-ar-last-week-v1';
const AR_FILTER_KEY='autoecount-ay-ar-filter-v1';
const AR_COLUMN_ORDER_KEY='autoecount-ay-ar-column-order-v1';
const AR_COLUMN_WIDTH_KEY='autoecount-ay-ar-column-width-v1';
const AR_SORT_KEY='autoecount-ay-ar-sort-v1';
const AR_BOX_OPEN_KEY='autoecount-ay-ar-box-open-v1';
let arState={sales:[],payments:[],historyMeta:null,weeks:[],activeWeek:'',weekMeta:null,weekRows:[],actions:new Map(),customerSettings:new Map(),filter:'all',location:'all',paymentDayFilter:'all',search:'',loading:false,boxFilters:{},boxSorts:{},columnOrder:[],columnWidths:{},boxOpen:{},sampleExpanded:{}};
let arSelectedFiles={balance:null,sales:[],payments:[],midweek:[]};
const TAX_HISTORY_2026=[{"month":"2026-01","salesTax":277714001,"salesCash":6807845,"purchase":242023594},{"month":"2026-02","salesTax":318286325,"salesCash":6778227,"purchase":622682032},{"month":"2026-03","salesTax":689165515,"salesCash":18976291,"purchase":298690486},{"month":"2026-04","salesTax":693013290,"salesCash":13236973,"purchase":660433281},{"month":"2026-05","salesTax":657112348,"salesCash":17253582,"purchase":472480167},{"month":"2026-06","salesTax":617992386,"salesCash":15228100,"purchase":318624886},{"month":"2026-07","salesTax":529128089,"salesCash":8260827,"purchase":197673259}];
const TAX_LAST_MONTH_KEY='autoecount-ay-tax-last-month-v1';
const DEFAULT_TAX_PURCHASE_MASTERS=[
  {id:'seed01',name:'사입비(대박사입)',lastAmount:93000,order:1},
  {id:'seed02',name:'㈜알앤케이어패럴',lastAmount:176337330,order:2},
  {id:'seed03',name:'㈜뉴숄더',lastAmount:11030000,order:3},
  {id:'seed04',name:'에이빌딩 임차료',lastAmount:2100000,order:4},
  {id:'seed05',name:'에이빌딩 관리비',lastAmount:282422,order:5},
  {id:'seed06',name:'남평화상가 관리비 110호',lastAmount:241780,order:6},
  {id:'seed07',name:'남평화상가 주차비',lastAmount:500000,order:7},
  {id:'seed08',name:'㈜딜리셔스',lastAmount:941715,order:8},
  {id:'seed09',name:'컴119',lastAmount:39000,order:9},
  {id:'seed10',name:'알자나',lastAmount:50000,order:10},
  {id:'seed11',name:'이카운트㈜',lastAmount:40000,order:11},
  {id:'seed12',name:'세무법인프라임',lastAmount:350000,order:12},
  {id:'seed13',name:'명호비닐봉투',lastAmount:995000,order:13},
  {id:'seed14',name:'산은캐피탈',lastAmount:3215300,order:14},
  {id:'seed15',name:'주식회사 케이티',lastAmount:75225,order:15},
  {id:'seed16',name:'lg유플러스',lastAmount:38114,order:16},
  {id:'seed17',name:'SK텔레콤',lastAmount:11025,order:17},
  {id:'seed18',name:'한국전력공사',lastAmount:633348,order:18},
  {id:'seed19',name:'남평화상가 임차료 (수기계산서)',lastAmount:700000,order:19}
];

const selectedFiles={jangki:[],customer:[],item:[]};
const DRAFT_DB='autoecount-ay-draft-v1', DRAFT_STORE='draftFiles', JOB_STORE='jobs';
function openDraftDB(){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open(DRAFT_DB,2);
    req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains(DRAFT_STORE))db.createObjectStore(DRAFT_STORE,{keyPath:'id'});if(!db.objectStoreNames.contains(JOB_STORE))db.createObjectStore(JOB_STORE,{keyPath:'id'});};
    req.onsuccess=()=>resolve(req.result); req.onerror=()=>reject(req.error);
  });
}
async function saveDraftFile(kind,file){
  const db=await openDraftDB();
  const id=kind+'|'+fileKey(file);
  await new Promise((resolve,reject)=>{
    const tx=db.transaction(DRAFT_STORE,'readwrite');
    tx.objectStore(DRAFT_STORE).put({id,kind,name:file.name,size:file.size,lastModified:file.lastModified,type:file.type||'',blob:file});
    tx.oncomplete=resolve; tx.onerror=()=>reject(tx.error);
  });
  db.close();
}
async function deleteDraftFile(kind,file){
  const db=await openDraftDB();
  const id=kind+'|'+fileKey(file);
  await new Promise((resolve,reject)=>{
    const tx=db.transaction(DRAFT_STORE,'readwrite');
    tx.objectStore(DRAFT_STORE).delete(id);
    tx.oncomplete=resolve; tx.onerror=()=>reject(tx.error);
  });
  db.close();
}
async function clearDraftFiles(){
  const db=await openDraftDB();
  await new Promise((resolve,reject)=>{
    const tx=db.transaction(DRAFT_STORE,'readwrite');
    tx.objectStore(DRAFT_STORE).clear();
    tx.oncomplete=resolve; tx.onerror=()=>reject(tx.error);
  });
  db.close();
}
async function restoreDraftFiles(){
  try{
    const db=await openDraftDB();
    const rows=await new Promise((resolve,reject)=>{
      const tx=db.transaction(DRAFT_STORE,'readonly');
      const req=tx.objectStore(DRAFT_STORE).getAll();
      req.onsuccess=()=>resolve(req.result||[]); req.onerror=()=>reject(req.error);
    });
    db.close();
    for(const r of rows){
      const f=new File([r.blob],r.name,{type:r.type||'',lastModified:r.lastModified||Date.now()});
      if(selectedFiles[r.kind] && !selectedFiles[r.kind].some(x=>fileKey(x)===fileKey(f))) selectedFiles[r.kind].push(f);
    }
    ['jangki','customer','item'].forEach(renderSelectedFiles);
    if(rows.length){
      $('statusBox').innerHTML=`<p class="ok">✓ 이전에 검수 중이던 파일 ${rows.length.toLocaleString()}개를 이 PC에서 복원했습니다.</p>`;
    }
  }catch(e){console.warn('임시파일 복원 실패',e);}
}


function fileKey(f){return [f.name,f.size,f.lastModified].join('|')}
async function addFiles(kind,files){
  const incoming=[...files].filter(f=>/\.(xlsx|xls)$/i.test(f.name));
  if((kind==='jangki'||kind==='customer')&&!loadingJob)activeJobId=null;
  if(kind==='customer'){
    if(!incoming.length)return;
    for(const old of selectedFiles.customer)await deleteDraftFile('customer',old);
    const latest=incoming[incoming.length-1];
    selectedFiles.customer=[latest];
    await saveDraftFile('customer',latest);
    renderSelectedFiles('customer');
    updateMasterStats();
    return;
  }

  const arr=selectedFiles[kind],seen=new Set(arr.map(fileKey));
  for(const f of incoming){
    const k=fileKey(f);
    if(!seen.has(k)){arr.push(f);seen.add(k);await saveDraftFile(kind,f);}
  }
  renderSelectedFiles(kind);
}
window.removeSelectedFile=async function(kind,index){
  if((kind==='jangki'||kind==='customer')&&!loadingJob)activeJobId=null;
  const f=selectedFiles[kind][index];
  if(f)await deleteDraftFile(kind,f);
  selectedFiles[kind].splice(index,1);
  renderSelectedFiles(kind);
}
window.downloadSelectedFile=function(kind,index){
  try{
    const f=selectedFiles?.[kind]?.[index];
    if(!f)throw new Error('다운로드할 파일을 찾지 못했습니다.');
    const url=URL.createObjectURL(f),a=document.createElement('a');
    a.href=url;a.download=f.name||'원본파일.xlsx';document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){showError(e)}
}
function renderAllDraftFiles(){
  const labels={jangki:'장끼/일별정산',customer:'거래처 기준정보',item:'품목 기준정보'};
  const total=selectedFiles.jangki.length+selectedFiles.customer.length+selectedFiles.item.length;
  const countEl=$('draftCount'),box=$('draftAllList');
  if(countEl)countEl.textContent=`(${total.toLocaleString()}개)`;
  if(!box)return;
  let h='';
  for(const kind of ['jangki','customer','item']){
    const arr=selectedFiles[kind];
    h+=`<div class="draftgroup"><div class="drafttitle">${labels[kind]} · ${arr.length.toLocaleString()}개</div>`;
    if(!arr.length)h+='<div class="draftempty">없음</div>';
    else h+='<div class="filechips">'+arr.map((f,i)=>`<span class="filechip" title="${escAttr(f.name)}"><span class="fname">${esc(f.name)}</span><button type="button" class="chipDownload" aria-label="다운로드" title="이 파일 다시 다운로드" onclick="downloadSelectedFile('${kind}',${i})">↓</button><button type="button" aria-label="삭제" title="목록에서 제거" onclick="removeSelectedFile('${kind}',${i})">×</button></span>`).join('')+'</div>';
    h+='</div>';
  }
  box.innerHTML=h;
}
function renderSelectedFiles(kind){
  const ids={
    jangki:{chips:'jangkiChips',btn:null},
    customer:{chips:'customerChips',btn:'importCustomerBtn'},
    item:{chips:'itemChips',btn:'importItemBtn'}
  }[kind];
  const arr=selectedFiles[kind],box=$(ids.chips);
  box.innerHTML=arr.map((f,i)=>`<span class="filechip" title="${escAttr(f.name)}"><span class="fname">${esc(f.name)}</span><button type="button" class="chipDownload" aria-label="다운로드" title="이 파일 다시 다운로드" onclick="downloadSelectedFile('${kind}',${i})">↓</button><button type="button" aria-label="삭제" title="목록에서 제거" onclick="removeSelectedFile('${kind}',${i})">×</button></span>`).join('');
  if(ids.btn)$(ids.btn).disabled=!user||arr.length===0;
  renderAllDraftFiles();
  updateMasterStats();
}
function setupDropZone(kind,inputId,dropId){
  const input=$(inputId),drop=$(dropId);
  drop.onclick=()=>input.click();
  input.addEventListener('change',async()=>{await addFiles(kind,input.files);input.value='';});
  ['dragenter','dragover'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();e.stopPropagation();drop.classList.add('dragover');}));
  ['dragleave','drop'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();e.stopPropagation();drop.classList.remove('dragover');}));
  drop.addEventListener('drop',async e=>await addFiles(kind,e.dataTransfer.files));
}
function genericFileAccepted(input,file){
  const accept=(input.accept||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);if(!accept.length)return true;
  const name=(file.name||'').toLowerCase(),type=(file.type||'').toLowerCase();return accept.some(a=>a.startsWith('.')?name.endsWith(a):a.endsWith('/*')?type.startsWith(a.slice(0,-1)):type===a);
}
function genericSetInputFiles(input,files){
  try{const dt=new DataTransfer();for(const f of files)dt.items.add(f);input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true}catch(e){console.warn('파일 목록 갱신 실패',e);return false}
}
function genericFileUiBox(input){return document.querySelector(`.genericFileUi[data-for="${CSS.escape(input.id)}"]`)}
function renderGenericFileInput(input){
  const box=genericFileUiBox(input);if(!box)return;const files=[...(input.files||[])];
  box.innerHTML=files.map((f,i)=>`<span class="genericFileChip" title="${escAttr(f.name)}"><span class="gfname">${esc(f.name)}</span><button type="button" data-file-remove="${i}" aria-label="첨부 취소">×</button></span>`).join('');
  box.querySelectorAll('[data-file-remove]').forEach(btn=>btn.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();const idx=Number(btn.dataset.fileRemove),left=[...(input.files||[])].filter((_,i)=>i!==idx);genericSetInputFiles(input,left)}));
}
function setupGenericFileInputs(){
  const skip=new Set(['jangkiFiles','customerFile','itemFile']);
  document.querySelectorAll('input[type="file"][id]').forEach(input=>{
    if(skip.has(input.id)||input.dataset.genericFileReady==='1')return;input.dataset.genericFileReady='1';
    const anyLabel=input.closest('label'),label=input.closest('label.filePickLabel'),host=(anyLabel?.parentElement)||input.parentElement;if(!host)return;
    let box=document.createElement('div');box.className='genericFileUi';box.dataset.for=input.id;host.appendChild(box);
    const target=anyLabel||input;target.classList.add('genericDropTarget');if(label)label.classList.add('fileDragReady');target.title=(target.title?target.title+' · ':'')+'파일을 여기로 드래그해서 첨부할 수 있습니다.';
    ['dragenter','dragover'].forEach(ev=>target.addEventListener(ev,e=>{e.preventDefault();e.stopPropagation();target.classList.add('fileDragOver')}));
    ['dragleave','drop'].forEach(ev=>target.addEventListener(ev,e=>{e.preventDefault();e.stopPropagation();target.classList.remove('fileDragOver')}));
    target.addEventListener('drop',e=>{const incoming=[...(e.dataTransfer?.files||[])].filter(f=>genericFileAccepted(input,f));if(!incoming.length)return;const current=input.multiple?[...(input.files||[])]:[],seen=new Set(current.map(fileKey)),merged=[...current];for(const f of incoming){const k=fileKey(f);if(!seen.has(k)){merged.push(f);seen.add(k)}}genericSetInputFiles(input,input.multiple?merged:incoming.slice(0,1))});
    input.addEventListener('change',()=>{renderGenericFileInput(input);setTimeout(()=>renderGenericFileInput(input),0)});renderGenericFileInput(input);
  });
}

const $=id=>document.getElementById(id);
function norm(v){return (v==null?'':String(v)).trim().replace(/\s+/g,' ')}
function num(v){if(v==null||v==='')return 0; const n=Number(String(v).replace(/,/g,'')); return Number.isFinite(n)?n:0}
function ymd(v){let s=String(v??'').trim(); if(/^\d{8}$/.test(s))return s; const m=s.match(/(20\d{2})\D?(\d{2})\D?(\d{2})/); return m?m[1]+m[2]+m[3]:''}
// 파일명에서 날짜(YYYYMMDD)를 읽는다. refDate는 4자리(MMDD) 파일명의 연도를 판단하는 기준일(기본: 오늘).
// · 8자리 YYYYMMDD(구분자 - _ . 공백 허용): 20261228 매장.xlsx, 2026-12-30 창고.xlsx → 20261228, 20261230
// · 6자리 YYMMDD: 261228 매장.xlsx → 20261228
// · 4자리 MMDD: 1228 매장.xlsx → 기준일 연도. 기준일보다 7일 넘게 미래면 작년(연말·연초 업로드 연도 보정)
// · 기간 파일명(261228-261230 매장상세.xlsx 등)과 달력에 없는 날짜(9999, 1340)는 ''.
function dateFromFilename(name,refDate){
  const s=String(name==null?'':name);
  const pad2=n=>String(n).padStart(2,'0');
  const validYmd=(y,m,d)=>{y=Number(y);m=Number(m);d=Number(d);if(!(y>=1900&&y<=2999&&m>=1&&m<=12&&d>=1&&d<=31))return '';const dt=new Date(Date.UTC(y,m-1,d));return dt.getUTCFullYear()===y&&dt.getUTCMonth()===m-1&&dt.getUTCDate()===d?String(y)+pad2(m)+pad2(d):'';};
  const mdOk=(m,d)=>{m=Number(m);d=Number(d);return m>=1&&m<=12&&d>=1&&d<=new Date(Date.UTC(2000,m,0)).getUTCDate();};
  // 261228-261230 매장상세.xlsx, 1228-1230 창고상세.xlsx 같은 기간 파일명은 한 날짜의 파일이 아니므로 날짜로 보지 않는다.
  const rng=s.match(/(?:^|\D)(\d{4}|\d{6}|\d{8})\s*[-~]\s*(\d{4}|\d{6}|\d{8})(?:\D|$)/);
  if(rng&&rng[1].length===rng[2].length){
    const okEnd=t=>t.length===8?!!validYmd(t.slice(0,4),t.slice(4,6),t.slice(6,8)):t.length===6?mdOk(t.slice(2,4),t.slice(4,6)):mdOk(t.slice(0,2),t.slice(2,4));
    if(okEnd(rng[1])&&okEnd(rng[2]))return '';
  }
  let m=s.match(/(?:^|\D)(20\d{2})[-_. ]?(\d{2})[-_. ]?(\d{2})(?!\d)/);
  if(m){const v=validYmd(m[1],m[2],m[3]);if(v)return v;}
  m=s.match(/(?:^|\D)(\d{2})(\d{2})(\d{2})(?!\d)/);
  if(m){const v=validYmd(2000+Number(m[1]),m[2],m[3]);if(v)return v;}
  m=s.match(/(?:^|\D)(\d{2})(\d{2})(?!\d)/);
  if(m){
    const ref=(refDate instanceof Date&&!isNaN(refDate.getTime()))?refDate:new Date();
    const y=ref.getFullYear(),mm=Number(m[1]),dd=Number(m[2]);
    if(!validYmd(y,mm,dd))return '';
    const cand=new Date(y,mm-1,dd),today=new Date(y,ref.getMonth(),ref.getDate());
    const daysAhead=Math.round((cand-today)/86400000);
    return String(daysAhead>7?y-1:y)+pad2(mm)+pad2(dd);
  }
  return '';
}
function roundAway(n){return n>=0?Math.floor(n+0.5):Math.ceil(n-0.5)}
function roundUnitIncluded(n){return roundAway(n/1.1)}
function keyTicket(loc,date,no,cust){return [loc,date,String(no),norm(cust)].join('|')}
function safeId(s){return encodeURIComponent(norm(s)).slice(0,1400)}
function isSampleCustomer(customer){
  return /(?:^|[^A-Za-z])s\s*[\/.]?\s*p(?:\s*(?:봄|여름|가을|겨울))?\s*$/i.test(norm(customer))
}
function findVatRuleCustomer(v){
  const q=norm(v);
  if(!q)return null;
  const c=(cloud.runtimeCustomers||[]).find(x=>norm(x.code)===q||norm(x.name)===q||norm(x.jangkiName)===q);
  if(!c)return {query:q,customer:q,code:'',name:q,jangkiName:''};
  return {query:q,customer:norm(c.jangkiName)||norm(c.name),code:norm(c.code),name:norm(c.name),jangkiName:norm(c.jangkiName)};
}
/* v5.0 (D): VAT 규칙은 '장끼명' 하나를 키로 쓴다.
   예전에는 저장 경로마다 키가 달라(장끼명·이카운트명·코드) 같은 거래처가 목록에 두 줄로 보이고
   어느 값이 적용될지가 엑셀의 이름 표기에 따라 갈렸다. 저장·삭제·적용을 모두 이 키로 맞춘다. */
const vatRuleMasterCache={source:null,size:-1,byKey:new Map()};
function vatRuleMasterRecord(customer){
  const q=norm(customer);
  if(!q)return null;
  const rows=cloud.runtimeCustomers||[];
  if(vatRuleMasterCache.source!==rows||vatRuleMasterCache.size!==rows.length){
    Object.assign(vatRuleMasterCache,{source:rows,size:rows.length,byKey:new Map()});
  }
  const cache=vatRuleMasterCache.byKey;
  if(cache.has(q))return cache.get(q);
  const rec=rows.find(x=>norm(x.jangkiName)===q)||rows.find(x=>norm(x.code)===q)||rows.find(x=>norm(x.name)===q)||null;
  cache.set(q,rec);
  return rec;
}
function vatRuleCanonicalKey(customer){
  const q=norm(customer);
  if(!q)return '';
  if(q==='신상마켓-*')return '__shinsang_default__';
  const m=vatRuleMasterRecord(q);
  return norm(m?.jangkiName)||norm(m?.name)||norm(m?.code)||q;
}
/* 이 거래처를 가리킬 수 있는 키(장끼명=정식 키, 이카운트명·코드=옛 키).
   이름만 우연히 같은 다른 거래처(코드가 다름)는 섞지 않는다. */
function vatRuleRelatedKeys(customer){
  const q=norm(customer);
  const canonical=vatRuleCanonicalKey(q);
  if(!canonical)return {canonical:'',keys:[]};
  if(canonical==='__shinsang_default__')return {canonical,keys:[canonical]};
  const m=vatRuleMasterRecord(q);
  if(!m)return {canonical,keys:[canonical]};
  const code=norm(m.code);
  const sameCustomer=v=>{
    const k=norm(v);if(!k)return false;
    if(k===canonical)return true;
    const other=vatRuleMasterRecord(k);
    return !other||norm(other.code)===code;
  };
  return {canonical,keys:[...new Set([canonical,...[norm(m.name),code,q].filter(sameCustomer)])]};
}
/* 장끼명 문서 한 개로 저장하고, 같은 거래처의 옛 이카운트명·코드 문서는 지운다. */
async function saveVatRuleForCustomer(customer,mode,fields={}){
  const {canonical,keys}=vatRuleRelatedKeys(customer);
  const key=canonical||norm(customer);
  if(!key)throw new Error('VAT 규칙을 저장할 거래처를 확인하지 못했습니다.');
  const data={...fields,customer:key,mode,updatedAt:firebase.firestore.FieldValue.serverTimestamp()};
  await userCol('vatRules').doc(safeId(key)).set(data,{merge:true});
  if(!cloud.vatRules)cloud.vatRules=new Map();
  cloud.vatRules.set(key,mode);
  // 같은 거래처가 옛 키로 하나 더 남아 값이 갈리지 않도록 옛 키 문서를 정리한다.
  const removed=[];
  for(const k of keys){
    if(!k||k===key||k==='__shinsang_default__')continue;
    if(!cloud.vatRules.has(k))continue;
    await userCol('vatRules').doc(safeId(k)).delete();
    cloud.vatRules.delete(k);removed.push(k);
  }
  return {key,removed};
}
/* 이 거래처의 규칙을 장끼명·옛 키 모두 지운다(삭제 후 값이 남지 않게). */
async function deleteVatRuleForCustomer(customer){
  const {canonical,keys}=vatRuleRelatedKeys(customer);
  const targets=[...new Set([canonical,...keys,norm(customer)].filter(Boolean))];
  const removed=[];
  for(const k of targets){
    if(!cloud.vatRules?.has?.(k))continue;
    await userCol('vatRules').doc(safeId(k)).delete();
    cloud.vatRules.delete(k);removed.push(k);
  }
  return removed;
}
function getVatRuleInfo(customer){
  const c=norm(customer),{canonical,keys}=vatRuleRelatedKeys(c);
  // 장끼명(정식 키)이 항상 먼저. 옛 이카운트명·코드 규칙은 장끼명 규칙이 없을 때만 쓴다.
  const ordered=[...new Set([canonical,...keys,c].filter(Boolean))];
  for(const k of ordered){
    if(!cloud.vatRules.has(k))continue;
    const v=cloud.vatRules.get(k),legacy=k!==canonical;
    if(v==='none')return {mode:null,source:legacy?`사용자 자동적용 제외(옛 키: ${k})`:'사용자 자동적용 제외',blocked:true,key:k,legacy};
    return {mode:v,source:legacy?`Firebase 저장규칙(옛 키: ${k})`:'Firebase 저장규칙',key:k,legacy};
  }
  for(const k of ordered)if(LEARNED_VAT_RULES[k])return {mode:LEARNED_VAT_RULES[k],source:'기존 학습규칙',key:k};
  if(ordered.some(k=>k.startsWith('신상마켓-'))){
    if(cloud.vatRules.has('__shinsang_default__')){const v=cloud.vatRules.get('__shinsang_default__');return v==='none'?{mode:null,source:'사용자 자동적용 제외',blocked:true,key:'__shinsang_default__'}:{mode:v,source:'Firebase 신상마켓 기본규칙',key:'__shinsang_default__'};}
    return {mode:'separate',source:'신상마켓 기본규칙'};
  }
  return {mode:null,source:null};
}
function getVatRule(customer){return getVatRuleInfo(customer).mode}
function vatModeText(mode){return mode==='included'?'부가세 포함 → 단가÷1.1':mode==='separate'?'부가세 별도 → 단가 그대로':'미설정'}
function showVatRuleManagerStatus(message,kind=''){const el=$('vatRuleManagerStatus');if(!el)return;el.className='ruleStatus '+(kind||'');el.innerHTML=message}
function lookupVatRuleManager(){
  const target=findVatRuleCustomer($('vatRuleCustomerInput')?.value||'');
  if(!target){showVatRuleManagerStatus('거래처코드 또는 거래처명을 입력해 주세요.','bad');return null}
  const info=getVatRuleInfo(target.customer);
  if(info.mode&&$('vatRuleModeInput'))$('vatRuleModeInput').value=info.mode;
  const label=`${target.code?esc(target.code)+' · ':''}${esc(target.name||target.customer)}${target.jangkiName&&target.jangkiName!==target.name?' · 장끼 '+esc(target.jangkiName):''}`;
  showVatRuleManagerStatus(`<b>${label}</b> · 현재 <b>${esc(vatModeText(info.mode))}</b>${info.source?' · '+esc(info.source):' · 저장된 규칙 없음'}`,info.mode?'ok':'');
  return target;
}
async function saveVatRuleManager(){
  try{
    if(!user)throw new Error('로그인 후 저장해 주세요.');
    const target=findVatRuleCustomer($('vatRuleCustomerInput')?.value||''),mode=$('vatRuleModeInput')?.value||'';
    if(!target||!mode)throw new Error('거래처와 VAT 규칙을 선택해 주세요.');
    const saved=await saveVatRuleForCustomer(target.customer,mode,{code:target.code||'',name:target.name||'',jangkiName:target.jangkiName||''});
    showVatRuleManagerStatus(`<b>${esc(target.code||'')} ${esc(target.name||saved.key)}</b> · <b>${esc(vatModeText(mode))}</b>으로 저장했습니다. 장끼명 <b>${esc(saved.key)}</b> 한 줄로 저장됩니다.${saved.removed.length?` 옛 키 ${saved.removed.length}건을 정리했습니다.`:''} 현재 열어둔 장끼가 있으면 <b>자동 변환·검수</b>를 다시 눌러 반영해 주세요.`,'ok');
  }catch(e){showVatRuleManagerStatus(esc(e.message||e),'bad')}
}
async function deleteVatRuleManager(){
  try{
    if(!user)throw new Error('로그인 후 삭제해 주세요.');
    const target=findVatRuleCustomer($('vatRuleCustomerInput')?.value||'');if(!target)throw new Error('거래처를 입력해 주세요.');
    const removed=await deleteVatRuleForCustomer(target.customer);
    const info=getVatRuleInfo(target.customer);
    showVatRuleManagerStatus(`<b>${esc(target.code||'')} ${esc(target.name||target.customer)}</b>의 사용자 저장규칙을 삭제했습니다(${removed.length}건). 현재 적용값: <b>${esc(vatModeText(info.mode))}</b>${info.source?' · '+esc(info.source):''}`,'ok');
    if(info.mode&&$('vatRuleModeInput'))$('vatRuleModeInput').value=info.mode;
  }catch(e){showVatRuleManagerStatus(esc(e.message||e),'bad')}
}
function renderItemRuleManager(){
  const box=$('itemRuleManagerList'),status=$('itemRuleManagerStatus');if(!box||!status)return;
  const q=norm($('itemRuleSearchInput')?.value||'').toLowerCase();
  const rows=[...(cloud.aliases||new Map()).values()].map(r=>({
    alias:norm(r.alias),itemCode:norm(r.itemCode||r.manualCode||''),itemName:norm(r.itemName||''),manual:!!r.manualCode
  })).filter(r=>!q||[r.alias,r.itemCode,r.itemName].some(v=>v.toLowerCase().includes(q))).sort((a,b)=>a.alias.localeCompare(b.alias,'ko'));
  const total=(cloud.aliases||new Map()).size;
  status.innerHTML=`저장된 품목 수동매칭 <b>${Number(total).toLocaleString()}개</b>${q?` · 검색결과 <b>${rows.length.toLocaleString()}개</b>`:''}`;
  if(!rows.length){box.innerHTML='<div class="jobEmpty">'+(total?'검색조건에 맞는 규칙이 없습니다.':'아직 저장된 품목 수동매칭 규칙이 없습니다.')+'</div>';return;}
  box.innerHTML=`<table><thead><tr><th>장끼 품목명</th><th>이카운트 품목코드</th><th>이카운트 품목명</th><th>저장형태</th><th>관리</th></tr></thead><tbody>${rows.map(r=>`<tr><td><b>${esc(r.alias)}</b></td><td>${esc(r.itemCode||'-')}</td><td>${esc(r.itemName||'-')}</td><td>${r.manual?'<span class="statusPill warn">직접 코드</span>':'<span class="statusPill ok">기준품목 연결</span>'}</td><td><button class="btn light" type="button" onclick="deleteItemAliasRule('${escAttr(r.alias)}')">규칙 삭제</button></td></tr>`).join('')}</tbody></table>`;
}
async function deleteItemAliasRule(alias){
  try{
    if(!user)throw new Error('로그인 후 삭제해 주세요.');
    alias=norm(alias);if(!alias)throw new Error('삭제할 품목규칙을 찾지 못했습니다.');
    if(!confirm(`품목 매칭규칙을 삭제할까요?\n${alias}`))return;
    await userCol('itemAliases').doc(safeId(alias)).delete();
    cloud.aliases.delete(alias);
    updateMasterStats();renderItemRuleManager();renderRulesDashboard();
    $('statusBox').innerHTML=`<p class="ok">✓ <b>${esc(alias)}</b> 품목 수동매칭 규칙을 삭제했습니다. 다음 변환부터 자동매칭되지 않습니다.</p>`;
  }catch(e){alert(e.message||e)}
}
function normalizeMemo(v){const s=norm(v); return s.replace(/샘플/g,'SAMPLE')}
function aoaFromSheet(wb,sheetName){return XLSX.utils.sheet_to_json(wb.Sheets[sheetName],{header:1,defval:null,raw:true,blankrows:false})}
async function readWb(file){const buf=await file.arrayBuffer(); return XLSX.read(buf,{type:'array',cellDates:false,cellText:false})}
async function readWbStyled(file){const buf=await file.arrayBuffer();return XLSX.read(buf,{type:'array',cellDates:false,cellText:false,cellStyles:true})}
function xlsxCellIsYellow(cell){try{const s=cell?.s||{},fill=s.fill||s,fg=fill?.fgColor||fill?.foregroundColor||{},rgb=String(fg.rgb||fg.argb||'').replace(/^FF/i,'').toUpperCase(),theme=Number(fg.theme);if(theme===7)return true;if(['FFC000','FFF2CC','FFF4CC','FFFF00','FFE699','FFD966'].includes(rgb))return true;return false}catch(e){return false}}
function findHeader(rows,need){for(let i=0;i<Math.min(rows.length,30);i++){const h=rows[i].map(norm); if(need.every(x=>h.includes(x)))return i} return -1}
function objectsFromRows(rows,headerIdx){const h=rows[headerIdx].map(norm); return rows.slice(headerIdx+1).map(r=>{const o={}; h.forEach((k,i)=>{if(k)o[k]=r[i]}); return o})}
function mapAdd(map,k,v){k=norm(k);v=norm(v); if(!k||!v)return; if(!map.has(k))map.set(k,new Set()); map.get(k).add(v)}
function mapResolve(map,k){const s=map.get(norm(k)); if(!s||s.size===0)return {ok:false,type:'missing'}; if(s.size>1)return {ok:false,type:'ambiguous',values:[...s]}; return {ok:true,value:[...s][0]}}
function customerByLatestCode(code){
  code=norm(code);
  if(!code)return null;
  return (cloud.runtimeCustomers||[]).find(c=>norm(c.code)===code)||null;
}
function resolveSavedCustomerAliasTarget(maps,alias,date){
  if(!alias)return null;
  // 새 구현은 원본 장끼명과 거래일/적용일을 우선한다. 구버전 alias 필드도 유지.
  if(typeof resolveCustomerAtDate==='function')return resolveCustomerAtDate(maps,norm(alias.alias),date);
  return null;
}
function resolveCustomer(maps,name,date){
  if(typeof resolveCustomerAtDate==='function')return resolveCustomerAtDate(maps,name,date);
  const key=norm(name),j=mapResolve(maps.jangki,key),e=mapResolve(maps.ecount,key);
  return j.ok?j:e;
}
function resolveItem(map,name){const key=norm(name);const once=currentItemOneTimeAliases[key];if(once?.itemCode)return {ok:true,value:once.itemCode,via:'jobItemAlias'};const alias=cloud.aliases.get(key); if(alias){if(alias.disabled)return {ok:false,type:'blocked',via:'itemDisabled'};return {ok:true,value:alias.itemCode,via:'alias'}} return mapResolve(map,name)}


