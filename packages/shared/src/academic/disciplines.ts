/**
 * Teaching disciplines: which degrees qualify someone to teach them, the course and title words
 * that name them, and their specialties. The degree rules follow the structure of the California
 * Community Colleges "Minimum Qualifications for Faculty and Administrators" (Disciplines List):
 * a master's in the discipline, or a bachelor's in it plus a master's in a named related field,
 * "or the equivalent"; career-technical disciplines ask for experience instead of a master's.
 * They are a summary for matching, never shown as the college's own words; the posting and the
 * official handbook decide. Covers every field, not one applicant (ADR 0002, Phase 1).
 */

export type DisciplineField =
  | 'life_sciences'
  | 'physical_sciences'
  | 'math_computing'
  | 'engineering'
  | 'health'
  | 'social_sciences'
  | 'humanities'
  | 'languages'
  | 'arts'
  | 'business'
  | 'education'
  | 'career_technical';

export interface Specialty {
  name: string;
  /** Course and title words for this specialty ("microbiology", "medical microbiology"). */
  terms: string[];
}

export interface Discipline {
  id: string;
  name: string;
  fa: string;
  field: DisciplineField;
  /** Words naming the discipline as a whole in titles and ads. */
  terms: string[];
  specialties: Specialty[];
  /** Master's (or doctorate) subjects that qualify on their own. */
  degreeSubjects: string[];
  /** A bachelor's in one of these plus a master's in one of `alsoMasters` also qualifies. */
  alsoBachelors?: string[];
  alsoMasters?: string[];
  /** Master's disciplines need a master's; career-technical ones a bachelor's or associate plus years of work. */
  minDegree: 'masters' | 'bachelors_plus_experience';
  /** A license the discipline needs (nursing, some health careers). */
  license?: string;
  related: string[];
}

const BIO_SUBJECTS = [
  'biology', 'biological science', 'biological sciences', 'biosciences', 'life science', 'life sciences', 'microbiology', 'medical microbiology',
  'molecular biology', 'cell biology', 'cellular biology', 'molecular and cell biology', 'genetics', 'human genetics', 'genomics', 'zoology',
  'botany', 'plant biology', 'physiology', 'anatomy', 'ecology', 'evolutionary biology', 'immunology', 'virology', 'bacteriology', 'mycology',
  'parasitology', 'entomology', 'marine biology', 'neurobiology', 'neuroscience', 'biomedical science', 'biomedical sciences', 'developmental biology',
  'microbial biology', 'infectious diseases', 'pathobiology',
];

export const DISCIPLINES: Discipline[] = [
  // Life sciences
  {
    id: 'biological_sciences',
    name: 'Biological Sciences',
    fa: 'علوم زیستی',
    field: 'life_sciences',
    terms: ['biology', 'biological sciences', 'biological science', 'life science', 'life sciences', 'bioscience', 'biosciences'],
    specialties: [
      { name: 'General Biology', terms: ['general biology', 'introductory biology', 'principles of biology', 'biology for non-majors', 'biology', 'biological sciences'] },
      { name: 'Microbiology', terms: ['microbiology', 'medical microbiology', 'bacteriology', 'virology', 'immunology', 'microbial'] },
      { name: 'Molecular and Cell Biology', terms: ['molecular biology', 'cell biology', 'cellular biology', 'molecular and cell biology', 'cell and molecular biology'] },
      { name: 'Genetics', terms: ['genetics', 'human genetics', 'genomics', 'heredity'] },
      { name: 'Anatomy and Physiology', terms: ['anatomy and physiology', 'anatomy & physiology', 'human anatomy', 'anatomy', 'physiology', 'a&p'] },
      { name: 'Botany', terms: ['botany', 'plant biology', 'plant science'] },
      { name: 'Zoology', terms: ['zoology', 'animal biology'] },
      { name: 'Ecology and Environmental Biology', terms: ['ecology', 'environmental biology', 'conservation biology', 'field biology'] },
      { name: 'Marine Biology', terms: ['marine biology'] },
    ],
    degreeSubjects: BIO_SUBJECTS,
    alsoBachelors: BIO_SUBJECTS,
    alsoMasters: ['biochemistry', 'biophysics', 'marine science'],
    minDegree: 'masters',
    related: ['biotechnology', 'chemistry', 'health', 'nutrition', 'environmental_science'],
  },
  {
    id: 'biotechnology',
    name: 'Biotechnology',
    fa: 'زیست‌فناوری',
    field: 'career_technical',
    terms: ['biotechnology', 'biomanufacturing', 'bioprocessing', 'biotech'],
    specialties: [{ name: 'Biotechnology', terms: ['biotechnology', 'biomanufacturing', 'bioprocessing', 'biotech laboratory'] }],
    degreeSubjects: [...BIO_SUBJECTS, 'biotechnology', 'biochemistry', 'chemistry', 'engineering', 'bioengineering'],
    minDegree: 'bachelors_plus_experience',
    related: ['biological_sciences', 'chemistry'],
  },
  {
    id: 'environmental_science',
    name: 'Environmental Science',
    fa: 'علوم محیط زیست',
    field: 'life_sciences',
    terms: ['environmental science', 'environmental sciences', 'environmental studies', 'sustainability'],
    specialties: [{ name: 'Environmental Science', terms: ['environmental science', 'environmental studies', 'sustainability'] }],
    degreeSubjects: ['environmental science', 'environmental sciences', 'environmental studies', 'ecology', 'biology', 'geology', 'environmental engineering'],
    minDegree: 'masters',
    related: ['biological_sciences', 'earth_sciences'],
  },
  // Physical sciences
  {
    id: 'chemistry',
    name: 'Chemistry',
    fa: 'شیمی',
    field: 'physical_sciences',
    terms: ['chemistry'],
    specialties: [
      { name: 'General Chemistry', terms: ['general chemistry', 'introductory chemistry', 'chemistry'] },
      { name: 'Organic Chemistry', terms: ['organic chemistry'] },
      { name: 'Biochemistry', terms: ['biochemistry'] },
      { name: 'Analytical Chemistry', terms: ['analytical chemistry', 'quantitative analysis'] },
    ],
    degreeSubjects: ['chemistry', 'biochemistry', 'chemical biology'],
    alsoBachelors: ['chemistry', 'biochemistry'],
    alsoMasters: ['chemical engineering', 'chemical physics', 'physics', 'molecular biology', 'geochemistry', 'biochemistry'],
    minDegree: 'masters',
    related: ['biological_sciences', 'physics'],
  },
  {
    id: 'physics',
    name: 'Physics',
    fa: 'فیزیک',
    field: 'physical_sciences',
    terms: ['physics'],
    specialties: [{ name: 'Physics', terms: ['physics', 'general physics', 'applied physics'] }],
    degreeSubjects: ['physics', 'applied physics', 'astrophysics', 'astronomy'],
    alsoBachelors: ['physics', 'astronomy'],
    alsoMasters: ['engineering', 'mathematics', 'applied mathematics', 'meteorology', 'geophysics'],
    minDegree: 'masters',
    related: ['astronomy', 'engineering', 'mathematics'],
  },
  {
    id: 'astronomy',
    name: 'Astronomy',
    fa: 'نجوم',
    field: 'physical_sciences',
    terms: ['astronomy', 'astrophysics'],
    specialties: [{ name: 'Astronomy', terms: ['astronomy', 'astrophysics'] }],
    degreeSubjects: ['astronomy', 'astrophysics', 'physics'],
    minDegree: 'masters',
    related: ['physics'],
  },
  {
    id: 'earth_sciences',
    name: 'Earth Sciences and Geology',
    fa: 'علوم زمین و زمین‌شناسی',
    field: 'physical_sciences',
    terms: ['geology', 'earth science', 'earth sciences', 'oceanography', 'meteorology', 'geoscience'],
    specialties: [
      { name: 'Geology', terms: ['geology', 'geoscience', 'earth science'] },
      { name: 'Oceanography', terms: ['oceanography', 'marine science'] },
      { name: 'Meteorology', terms: ['meteorology', 'atmospheric science', 'climate science'] },
    ],
    degreeSubjects: ['geology', 'geosciences', 'geoscience', 'earth science', 'earth sciences', 'geophysics', 'oceanography', 'meteorology', 'paleontology'],
    alsoBachelors: ['geology'],
    alsoMasters: ['geography', 'physics', 'geochemistry'],
    minDegree: 'masters',
    related: ['environmental_science', 'geography'],
  },
  // Math and computing
  {
    id: 'mathematics',
    name: 'Mathematics',
    fa: 'ریاضیات',
    field: 'math_computing',
    terms: ['mathematics', 'math'],
    specialties: [
      { name: 'Mathematics', terms: ['mathematics', 'math', 'algebra', 'calculus', 'precalculus', 'trigonometry', 'linear algebra', 'differential equations'] },
      { name: 'Statistics', terms: ['statistics', 'statistical methods', 'probability'] },
    ],
    degreeSubjects: ['mathematics', 'applied mathematics', 'math'],
    alsoBachelors: ['mathematics', 'applied mathematics'],
    alsoMasters: ['statistics', 'physics', 'mathematics education'],
    minDegree: 'masters',
    related: ['statistics_data', 'physics', 'computer_science'],
  },
  {
    id: 'statistics_data',
    name: 'Statistics and Data Science',
    fa: 'آمار و علم داده',
    field: 'math_computing',
    terms: ['statistics', 'data science', 'biostatistics'],
    specialties: [{ name: 'Statistics', terms: ['statistics', 'biostatistics', 'data science', 'data analytics'] }],
    degreeSubjects: ['statistics', 'biostatistics', 'data science', 'applied statistics', 'mathematics'],
    minDegree: 'masters',
    related: ['mathematics', 'computer_science'],
  },
  {
    id: 'computer_science',
    name: 'Computer Science',
    fa: 'علوم کامپیوتر',
    field: 'math_computing',
    terms: ['computer science', 'computer programming', 'programming', 'software development', 'web development', 'cybersecurity', 'computer information systems', 'information technology'],
    specialties: [
      { name: 'Computer Science', terms: ['computer science', 'programming', 'data structures', 'algorithms', 'software engineering'] },
      { name: 'Web Development', terms: ['web development', 'web design', 'javascript', 'front-end development'] },
      { name: 'Cybersecurity', terms: ['cybersecurity', 'information security', 'network security'] },
      { name: 'Computer Information Systems', terms: ['computer information systems', 'information technology', 'cis', 'computer applications'] },
    ],
    degreeSubjects: ['computer science', 'computer engineering', 'software engineering', 'information technology', 'information systems', 'computer information systems', 'cybersecurity', 'data science'],
    alsoBachelors: ['computer science', 'computer engineering'],
    alsoMasters: ['mathematics', 'cybernetics', 'business administration', 'accounting', 'engineering', 'information science', 'computer information systems', 'information systems'],
    minDegree: 'masters',
    related: ['mathematics', 'engineering', 'statistics_data'],
  },
  {
    id: 'engineering',
    name: 'Engineering',
    fa: 'مهندسی',
    field: 'engineering',
    terms: ['engineering'],
    specialties: [
      { name: 'Engineering', terms: ['engineering', 'statics', 'dynamics', 'circuits', 'engineering graphics', 'materials science'] },
      { name: 'Electrical Engineering', terms: ['electrical engineering', 'circuit analysis', 'electronics'] },
      { name: 'Mechanical Engineering', terms: ['mechanical engineering', 'thermodynamics'] },
      { name: 'Civil Engineering', terms: ['civil engineering', 'surveying'] },
    ],
    degreeSubjects: ['engineering', 'electrical engineering', 'mechanical engineering', 'civil engineering', 'chemical engineering', 'computer engineering', 'biomedical engineering', 'bioengineering', 'industrial engineering', 'aerospace engineering', 'environmental engineering'],
    alsoBachelors: ['engineering'],
    alsoMasters: ['mathematics', 'physics', 'computer science', 'chemistry', 'geology'],
    minDegree: 'masters',
    related: ['physics', 'mathematics', 'computer_science'],
  },
  // Health
  {
    id: 'nursing',
    name: 'Nursing',
    fa: 'پرستاری',
    field: 'health',
    terms: ['nursing', 'registered nursing', 'rn program', 'vocational nursing', 'lvn', 'clinical nursing'],
    specialties: [
      { name: 'Nursing', terms: ['nursing', 'registered nursing', 'medical-surgical', 'med-surg', 'pediatric nursing', 'obstetric', 'psychiatric nursing', 'clinical nursing'] },
      { name: 'Vocational Nursing', terms: ['vocational nursing', 'lvn', 'lpn'] },
    ],
    degreeSubjects: ['nursing'],
    alsoBachelors: ['nursing'],
    alsoMasters: ['health education', 'health science', 'public health'],
    minDegree: 'masters',
    license: 'Registered nurse license (and the state nursing board rules)',
    related: ['health'],
  },
  {
    id: 'health',
    name: 'Health and Health Education',
    fa: 'سلامت و آموزش سلامت',
    field: 'health',
    terms: ['health', 'health education', 'health science', 'public health', 'personal health', 'community health'],
    specialties: [
      { name: 'Health Education', terms: ['health education', 'personal health', 'community health', 'health science', 'public health'] },
      { name: 'Medical Terminology', terms: ['medical terminology', 'pharmacology', 'pathophysiology'] },
    ],
    degreeSubjects: ['health science', 'health education', 'public health', 'biology', 'nursing', 'kinesiology', 'physical education', 'exercise science', 'dietetics', 'nutrition'],
    alsoBachelors: ['health science', 'health education', 'public health', 'biology', 'nursing', 'kinesiology', 'physical education', 'exercise science', 'dietetics', 'nutrition'],
    alsoMasters: BIO_SUBJECTS,
    minDegree: 'masters',
    related: ['nursing', 'biological_sciences', 'nutrition', 'kinesiology'],
  },
  {
    id: 'nutrition',
    name: 'Nutrition and Dietetics',
    fa: 'تغذیه',
    field: 'health',
    terms: ['nutrition', 'dietetics', 'food science'],
    specialties: [{ name: 'Nutrition', terms: ['nutrition', 'dietetics', 'food science'] }],
    degreeSubjects: ['nutrition', 'dietetics', 'food science', 'nutritional science', 'biochemistry'],
    minDegree: 'masters',
    related: ['health', 'biological_sciences'],
  },
  {
    id: 'kinesiology',
    name: 'Kinesiology and Physical Education',
    fa: 'تربیت بدنی',
    field: 'health',
    terms: ['kinesiology', 'physical education', 'exercise science', 'athletics'],
    specialties: [{ name: 'Kinesiology', terms: ['kinesiology', 'physical education', 'exercise science', 'coaching'] }],
    degreeSubjects: ['kinesiology', 'physical education', 'exercise science', 'exercise physiology', 'adaptive physical education'],
    alsoBachelors: ['kinesiology', 'physical education', 'exercise science', 'exercise physiology'],
    alsoMasters: [...BIO_SUBJECTS, 'dance', 'health education', 'recreation administration', 'physical therapy'],
    minDegree: 'masters',
    related: ['health'],
  },
  {
    id: 'allied_health',
    name: 'Allied Health Careers',
    fa: 'رشته‌های پیراپزشکی',
    field: 'career_technical',
    terms: ['medical assisting', 'radiologic technology', 'respiratory therapy', 'emergency medical', 'emt', 'paramedic', 'pharmacy technology', 'dental hygiene', 'medical laboratory', 'clinical laboratory', 'phlebotomy', 'sonography'],
    specialties: [
      { name: 'Clinical and Medical Laboratory', terms: ['medical laboratory', 'clinical laboratory', 'phlebotomy', 'mlt'] },
      { name: 'Allied Health', terms: ['medical assisting', 'radiologic technology', 'respiratory therapy', 'emergency medical', 'emt', 'paramedic', 'pharmacy technology', 'dental hygiene', 'sonography'] },
    ],
    degreeSubjects: ['medical laboratory science', 'clinical laboratory science', 'microbiology', 'biology', 'radiologic technology', 'respiratory therapy', 'nursing', 'pharmacy', 'medicine', 'dental hygiene'],
    minDegree: 'bachelors_plus_experience',
    license: 'The license or certificate of the field, when the state requires one',
    related: ['health', 'nursing', 'biological_sciences'],
  },
  // Social sciences
  ...simple('psychology', 'Psychology', 'روان‌شناسی', 'social_sciences', ['psychology'], ['psychology', 'clinical psychology', 'counseling psychology', 'educational psychology'], ['counseling', 'sociology'], [['psychology'], ['counseling', 'sociology', 'statistics', 'neuroscience', 'social work']]),
  ...simple('sociology', 'Sociology', 'جامعه‌شناسی', 'social_sciences', ['sociology'], ['sociology'], ['psychology', 'anthropology'], [['sociology'], ['anthropology', 'ethnic studies', 'social work', 'psychology']]),
  ...simple('anthropology', 'Anthropology', 'انسان‌شناسی', 'social_sciences', ['anthropology', 'archaeology'], ['anthropology', 'archaeology'], ['sociology', 'history']),
  ...simple('economics', 'Economics', 'اقتصاد', 'social_sciences', ['economics'], ['economics', 'agricultural economics'], ['business'], [['economics'], ['business', 'business administration', 'business management', 'business education', 'finance', 'political science']]),
  ...simple('political_science', 'Political Science', 'علوم سیاسی', 'social_sciences', ['political science', 'government', 'public policy'], ['political science', 'government', 'international relations'], ['history'], [['political science', 'government', 'international relations'], ['economics', 'history', 'public administration', 'social science', 'sociology', 'ethnic studies', 'juris doctor', 'law']]),
  ...simple('history', 'History', 'تاریخ', 'social_sciences', ['history'], ['history'], ['political_science', 'ethnic_studies'], [['history'], ['political science', 'humanities', 'geography', 'area studies', 'women s studies', 'social science', 'ethnic studies']]),
  ...simple('geography', 'Geography', 'جغرافیا', 'social_sciences', ['geography', 'gis'], ['geography', 'geographic information science'], ['earth_sciences']),
  ...simple('ethnic_studies', 'Ethnic Studies', 'مطالعات قومی', 'social_sciences', ['ethnic studies', 'african american studies', 'chicano studies', 'asian american studies', 'native american studies'], ['ethnic studies', 'african american studies', 'chicano studies', 'asian american studies', 'native american studies'], ['history', 'sociology']),
  ...simple('counseling', 'Counseling', 'مشاوره', 'social_sciences', ['counseling', 'counselor'], ['counseling', 'rehabilitation counseling', 'school counseling', 'clinical psychology', 'social work', 'marriage and family therapy'], ['psychology']),
  // Humanities and languages
  ...simple('english', 'English', 'زبان و ادبیات انگلیسی', 'humanities', ['english', 'composition', 'literature', 'creative writing', 'writing'], ['english', 'literature', 'comparative literature', 'composition'], ['esl', 'reading', 'communication'], [['english', 'literature', 'comparative literature', 'composition'], ['linguistics', 'tesl', 'tesol', 'speech', 'reading', 'creative writing', 'journalism']]),
  ...simple('esl', 'English as a Second Language', 'آموزش انگلیسی به‌عنوان زبان دوم', 'languages', ['esl', 'english as a second language', 'tesol', 'english language learners'], ['tesol', 'tesl', 'teaching english as a second language', 'applied linguistics', 'linguistics', 'english'], ['english']),
  ...simple('reading', 'Reading', 'خواندن', 'humanities', ['reading', 'developmental reading'], ['reading', 'english', 'literacy'], ['english']),
  ...simple('communication', 'Communication Studies', 'مطالعات ارتباطات', 'humanities', ['communication studies', 'speech', 'public speaking', 'communication'], ['communication', 'communication studies', 'speech communication', 'rhetoric'], ['english', 'journalism']),
  ...simple('philosophy', 'Philosophy', 'فلسفه', 'humanities', ['philosophy', 'ethics', 'logic'], ['philosophy'], ['humanities_general'], [['philosophy'], ['humanities', 'religious studies']]),
  ...simple('humanities_general', 'Humanities', 'علوم انسانی', 'humanities', ['humanities'], ['humanities', 'philosophy', 'history', 'literature', 'art history'], ['philosophy', 'history']),
  ...simple('foreign_languages', 'World Languages', 'زبان‌های خارجی', 'languages', ['spanish', 'french', 'german', 'italian', 'arabic', 'persian', 'farsi', 'chinese', 'mandarin', 'japanese', 'korean', 'russian', 'american sign language', 'world languages', 'foreign language'], ['spanish', 'french', 'german', 'italian', 'arabic', 'persian', 'chinese', 'japanese', 'korean', 'russian', 'foreign languages'], ['esl'], [['spanish', 'french', 'german', 'italian', 'arabic', 'persian', 'chinese', 'japanese', 'korean', 'russian'], ['linguistics', 'spanish', 'french', 'german', 'italian', 'arabic', 'persian', 'chinese', 'japanese', 'korean', 'russian']]),
  ...simple('journalism', 'Journalism and Media', 'روزنامه‌نگاری و رسانه', 'humanities', ['journalism', 'mass communication', 'media studies', 'film studies'], ['journalism', 'mass communication', 'media studies', 'communication'], ['communication', 'english']),
  // Arts
  ...simple('art', 'Art and Art History', 'هنر و تاریخ هنر', 'arts', ['art', 'studio art', 'art history', 'drawing', 'painting', 'ceramics', 'sculpture', 'photography', 'graphic design', 'digital media'], ['art', 'fine arts', 'studio art', 'art history'], ['music', 'theater'], [['art', 'fine arts', 'studio art', 'art history'], ['humanities']]),
  ...simple('music', 'Music', 'موسیقی', 'arts', ['music'], ['music', 'music education', 'musicology', 'music performance'], ['art'], [['music'], ['humanities']]),
  ...simple('theater', 'Theater Arts and Dance', 'تئاتر و رقص', 'arts', ['theater', 'theatre', 'drama', 'dance'], ['theater', 'theatre', 'drama', 'dance'], ['art', 'music']),
  // Business
  ...simple('business', 'Business', 'بازرگانی و مدیریت', 'business', ['business', 'business administration', 'management', 'marketing', 'entrepreneurship', 'international business'], ['business administration', 'business', 'business management', 'accountancy', 'finance', 'marketing', 'business education', 'mba'], ['accounting', 'economics'], [['business administration', 'business', 'business management', 'accountancy', 'finance', 'marketing', 'economics'], ['economics', 'personnel management', 'public administration', 'juris doctor', 'law']]),
  ...simple('accounting', 'Accounting', 'حسابداری', 'business', ['accounting', 'bookkeeping'], ['accountancy', 'accounting'], ['business'], [['accounting', 'business administration', 'business', 'economics'], ['business', 'business administration', 'business education', 'economics', 'taxation', 'finance']]),
  // Education and library
  ...simple('child_development', 'Child Development and Early Childhood Education', 'رشد کودک و آموزش پیش‌دبستانی', 'education', ['child development', 'early childhood education', 'ece'], ['child development', 'early childhood education', 'human development', 'family studies', 'psychology'], ['education']),
  ...simple('education', 'Education', 'علوم تربیتی', 'education', ['education', 'teacher education', 'instructional design'], ['education', 'curriculum and instruction', 'educational leadership', 'instructional design', 'teacher education'], ['child_development']),
  ...simple('library', 'Library Science', 'کتابداری', 'education', ['library', 'librarian', 'information literacy'], ['library science', 'library and information science', 'information science'], ['education']),
  // Career-technical (a bachelor's or associate plus years of work in the field)
  ...cte('administration_of_justice', 'Administration of Justice', 'عدالت کیفری', ['administration of justice', 'criminal justice', 'criminology', 'law enforcement'], ['criminal justice', 'criminology', 'law', 'administration of justice']),
  ...cte('paralegal', 'Paralegal and Law', 'حقوق و دستیار حقوقی', ['paralegal', 'legal studies', 'business law'], ['law', 'juris doctor', 'legal studies', 'paralegal studies']),
  ...cte('culinary', 'Culinary Arts and Hospitality', 'آشپزی و مهمان‌داری', ['culinary', 'hospitality', 'baking', 'hotel management'], ['culinary arts', 'hospitality', 'hotel management']),
  ...cte('automotive', 'Automotive Technology', 'فناوری خودرو', ['automotive', 'auto technology', 'diesel technology'], ['automotive technology', 'mechanical engineering']),
  ...cte('electronics', 'Electronics and Electrical Technology', 'الکترونیک و برق', ['electronics', 'electrical technology', 'electrician'], ['electronics', 'electrical engineering']),
  ...cte('construction', 'Construction and Architecture', 'ساختمان و معماری', ['construction', 'architecture', 'drafting', 'cad'], ['architecture', 'construction management', 'civil engineering']),
  ...cte('cosmetology', 'Cosmetology', 'آرایشگری', ['cosmetology', 'esthetician', 'barbering'], ['cosmetology']),
  // More career-technical disciplines of the Disciplines List (2026-12-03: welding was missing,
  // so a welder with an associate degree and nine years of work was offered nothing).
  ...cte('welding', 'Welding', 'جوشکاری', ['welding', 'welder', 'weld inspection', 'welding technology'], ['welding', 'welding technology', 'welding engineering']),
  ...cte('hvac', 'Air Conditioning and Refrigeration', 'تهویه مطبوع و تبرید', ['hvac', 'air conditioning', 'refrigeration', 'heating and air', 'hvac-r', 'hvacr'], ['hvac', 'air conditioning', 'refrigeration', 'mechanical engineering']),
  ...cte('manufacturing', 'Manufacturing and Machine Tool Technology', 'ساخت و ماشین‌ابزار', ['machine tool', 'machining', 'machinist', 'cnc', 'manufacturing technology', 'industrial technology'], ['manufacturing', 'machine tool technology', 'industrial technology', 'mechanical engineering', 'manufacturing engineering']),
  ...cte('fire_technology', 'Fire Technology', 'آتش‌نشانی', ['fire technology', 'fire science', 'firefighter', 'fire academy', 'fire protection'], ['fire science', 'fire technology', 'fire protection', 'emergency management']),
  ...cte('real_estate', 'Real Estate', 'املاک', ['real estate'], ['real estate', 'business administration', 'finance']),
  ...cte('water_technology', 'Water and Wastewater Technology', 'فناوری آب و فاضلاب', ['water technology', 'wastewater', 'water treatment', 'water quality'], ['water technology', 'environmental engineering', 'civil engineering', 'environmental science']),
  ...cte('aviation', 'Aeronautics and Aviation', 'هوانوردی', ['aviation', 'aeronautics', 'aircraft maintenance', 'airframe', 'powerplant', 'pilot training'], ['aviation', 'aeronautics', 'aerospace engineering', 'aircraft maintenance']),
  ...cte('interior_design', 'Interior Design', 'طراحی داخلی', ['interior design'], ['interior design', 'architecture']),
];

function simple(
  id: string,
  name: string,
  fa: string,
  field: DisciplineField,
  terms: string[],
  degreeSubjects: string[],
  related: string[],
  /** A bachelor's in one of the first list plus a master's in one of the second. */
  also?: [string[], string[]]
): Discipline[] {
  return [
    {
      id,
      name,
      fa,
      field,
      terms,
      specialties: [{ name, terms }],
      degreeSubjects,
      ...(also ? { alsoBachelors: also[0], alsoMasters: also[1] } : {}),
      minDegree: 'masters',
      related,
    },
  ];
}

function cte(id: string, name: string, fa: string, terms: string[], degreeSubjects: string[]): Discipline[] {
  return [{ id, name, fa, field: 'career_technical', terms, specialties: [{ name, terms }], degreeSubjects, minDegree: 'bachelors_plus_experience', related: [] }];
}

export const DISCIPLINE_BY_ID: Record<string, Discipline> = Object.fromEntries(DISCIPLINES.map((d) => [d.id, d]));

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9؀-ۿ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Whether `text` contains `term` as whole words. */
export function hasTerm(text: string, term: string): boolean {
  const t = ` ${norm(text)} `;
  return t.includes(` ${norm(term)} `);
}

/** The disciplines and specialties a course title or job title names, most specific first. */
export function disciplinesInText(text: string): Array<{ discipline: Discipline; specialty?: Specialty; term: string }> {
  const found: Array<{ discipline: Discipline; specialty?: Specialty; term: string }> = [];
  for (const discipline of DISCIPLINES) {
    let best: { specialty?: Specialty; term: string } | null = null;
    for (const specialty of discipline.specialties) {
      for (const term of specialty.terms) {
        if (hasTerm(text, term) && (!best || term.length > best.term.length)) best = { specialty, term };
      }
    }
    if (!best) for (const term of discipline.terms) if (hasTerm(text, term) && (!best || term.length > best.term.length)) best = { term };
    if (best) found.push({ discipline, ...best });
  }
  // The longest (most specific) match first: "medical microbiology" before "biology".
  return found.sort((a, b) => b.term.length - a.term.length);
}

// "School of Science, Engineering and Mathematics", "Department of Chemistry and Biochemistry":
// the unit that hires, not the subject taught.
const ORG_UNIT = /\b(?:school|division|college|faculty|department|dept\.?|institute|center|centre)\s+of\s+[^-–—|(#:;]+/gi;

/**
 * The subjects a job title names, with the hiring unit's name set aside when the rest of the title
 * names one (2026-12-05: "Instructor of Chemistry - School of Science, Engineering and Mathematics"
 * was read as a mathematics post, the longest subject word winning).
 */
export function disciplinesInTitle(title: string): ReturnType<typeof disciplinesInText> {
  const rest = disciplinesInText(title.replace(ORG_UNIT, ' '));
  return rest.length ? rest : disciplinesInText(title);
}

const listOf = (items: string[], max: number) => {
  const shown = [...new Set(items)].slice(0, max);
  return shown.length <= 1 ? shown.join('') : `${shown.slice(0, -1).join(', ')} or ${shown[shown.length - 1]}`;
};

/**
 * The discipline's minimum qualifications in one sentence, from the rules above (a summary of
 * the California community colleges' Disciplines List; the college's posting decides).
 */
export function minimumQualificationSummary(d: Discipline): string {
  if (d.minDegree === 'bachelors_plus_experience') {
    return "A bachelor's degree and two years of professional experience in the field, or an associate degree and six years of professional experience, or the equivalent";
  }
  const masters = `A master's in ${listOf(d.degreeSubjects, 5)}`;
  const combo = d.alsoBachelors?.length && d.alsoMasters?.length ? `, or a bachelor's in ${listOf(d.alsoBachelors, 3)} and a master's in ${listOf(d.alsoMasters, 4)}` : '';
  return `${masters}${combo}, or the equivalent${d.license ? ` (${d.license})` : ''}`;
}
