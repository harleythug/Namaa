export interface TadawulCompanyInfo {
  code: string;
  name: string;
  sector: string;
  yieldPercent?: number;
  peRatio?: number;
  aliases?: string[];
}

/**
 * Official Saudi Exchange (Tadawul — saudiexchange.sa) Arabic company names & sectors.
 * Covers major Main Market (TASI) issuers, REITs, and ETFs, and acts together with
 * live Tadawul / Arabic market lookups for all 400+ Main Market & Nomu listings.
 */
export const TADAWUL_COMPANIES: Record<string, Omit<TadawulCompanyInfo, 'code'>> = {
  // المصارف (Banks)
  '1010': { name: 'الرياض', sector: 'المصارف', aliases: ['بنك الرياض'] },
  '1020': { name: 'الجزيرة', sector: 'المصارف', aliases: ['بنك الجزيرة'] },
  '1030': { name: 'الاستثمار', sector: 'المصارف', aliases: ['البنك السعودي للاستثمار'] },
  '1050': { name: 'بي إس إف', sector: 'المصارف', aliases: ['البنك السعودي الفرنسي', 'الفرنسي'] },
  '1060': { name: 'الأول', sector: 'المصارف', aliases: ['البنك السعودي الأول', 'ساب'] },
  '1080': { name: 'العربي', sector: 'المصارف', aliases: ['البنك العربي الوطني'] },
  '1111': { name: 'مجموعة تداول', sector: 'الخدمات المالية', aliases: ['تداول السعودية', 'مجموعة تداول السعودية'] },
  '1120': { name: 'الراجحي', sector: 'المصارف', yieldPercent: 3.0, peRatio: 20.5, aliases: ['مصرف الراجحي'] },
  '1140': { name: 'البلاد', sector: 'المصارف', aliases: ['بنك البلاد'] },
  '1150': { name: 'الإنماء', sector: 'المصارف', yieldPercent: 3.9, peRatio: 14.1, aliases: ['مصرف الإنماء'] },
  '1180': { name: 'الأهلي', sector: 'المصارف', yieldPercent: 5.1, peRatio: 10.6, aliases: ['البنك الأهلي السعودي'] },
  '1182': { name: 'أملاك', sector: 'الخدمات المالية', aliases: ['أملاك العالمية'] },
  '1183': { name: 'سهل', sector: 'الخدمات المالية', aliases: ['سهل للتمويل'] },

  // المواد الأساسية (Materials & Cement)
  '1201': { name: 'تكوين', sector: 'المواد الأساسية' },
  '1202': { name: 'مبكو', sector: 'المواد الأساسية' },
  '1210': { name: 'بي سي آي', sector: 'المواد الأساسية' },
  '1211': { name: 'معادن', sector: 'المواد الأساسية', yieldPercent: 0, peRatio: 31.2, aliases: ['التعدين العربية السعودية'] },
  '1212': { name: 'أسترا الصناعية', sector: 'السلع الرأسمالية' },
  '1214': { name: 'شاكر', sector: 'تجزئة السلع الكمالية' },
  '1301': { name: 'أسلاك', sector: 'المواد الأساسية' },
  '1302': { name: 'بوان', sector: 'السلع الرأسمالية' },
  '1303': { name: 'الصناعات الكهربائية', sector: 'السلع الرأسمالية' },
  '1304': { name: 'اليمامة للحديد', sector: 'المواد الأساسية' },
  '1320': { name: 'أنابيب السعودية', sector: 'المواد الأساسية' },
  '1321': { name: 'أنابيب الشرق', sector: 'المواد الأساسية' },
  '1322': { name: 'أماك', sector: 'المواد الأساسية' },
  '1323': { name: 'المتحدة لصناعات الكرتون', sector: 'المواد الأساسية' },
  '2001': { name: 'كيمانول', sector: 'المواد الأساسية' },
  '2010': { name: 'سابك', sector: 'المواد الأساسية', yieldPercent: 4.8, peRatio: 28.4, aliases: ['الشركة السعودية للصناعات الأساسية'] },
  '2020': { name: 'سابك للمغذيات الزراعية', sector: 'المواد الأساسية', aliases: ['سافكو'] },
  '2060': { name: 'التصنيع', sector: 'المواد الأساسية' },
  '2090': { name: 'جبسكو', sector: 'المواد الأساسية' },
  '2150': { name: 'زجاج', sector: 'المواد الأساسية' },
  '2170': { name: 'اللجين', sector: 'المواد الأساسية' },
  '2180': { name: 'فيبكو', sector: 'المواد الأساسية' },
  '2200': { name: 'أنابيب', sector: 'المواد الأساسية' },
  '2210': { name: 'نماء للكيماويات', sector: 'المواد الأساسية' },
  '2220': { name: 'معدنية', sector: 'المواد الأساسية' },
  '2240': { name: 'الزامل للصناعة', sector: 'السلع الرأسمالية' },
  '2250': { name: 'المجموعة السعودية', sector: 'المواد الأساسية' },
  '2290': { name: 'ينساب', sector: 'المواد الأساسية' },
  '2300': { name: 'صناعة الورق', sector: 'المواد الأساسية' },
  '2310': { name: 'سبكيم العالمية', sector: 'المواد الأساسية', aliases: ['سبكيم'] },
  '2330': { name: 'المتقدمة', sector: 'المواد الأساسية' },
  '2350': { name: 'كيان السعودية', sector: 'المواد الأساسية', aliases: ['كيان'] },
  '3001': { name: 'أسمنت حائل', sector: 'المواد الأساسية' },
  '3002': { name: 'أسمنت نجران', sector: 'المواد الأساسية' },
  '3003': { name: 'أسمنت المدينة', sector: 'المواد الأساسية' },
  '3004': { name: 'أسمنت الشمالية', sector: 'المواد الأساسية' },
  '3005': { name: 'أسمنت أم القرى', sector: 'المواد الأساسية' },
  '3007': { name: 'الواحة', sector: 'المواد الأساسية' },
  '3008': { name: 'الكثيري', sector: 'المواد الأساسية' },
  '3010': { name: 'أسمنت العربية', sector: 'المواد الأساسية' },
  '3020': { name: 'أسمنت اليمامة', sector: 'المواد الأساسية' },
  '3030': { name: 'أسمنت السعودية', sector: 'المواد الأساسية' },
  '3040': { name: 'أسمنت القصيم', sector: 'المواد الأساسية' },
  '3050': { name: 'أسمنت الجنوب', sector: 'المواد الأساسية' },
  '3060': { name: 'أسمنت ينبع', sector: 'المواد الأساسية' },
  '3080': { name: 'أسمنت الشرقية', sector: 'المواد الأساسية' },
  '3090': { name: 'أسمنت تبوك', sector: 'المواد الأساسية' },
  '3091': { name: 'أسمنت الجوف', sector: 'المواد الأساسية' },
  '3092': { name: 'أسمنت الرياض', sector: 'المواد الأساسية' },

  // الطاقة والمرافق العامة (Energy & Utilities)
  '2030': { name: 'المصافي', sector: 'الطاقة' },
  '2080': { name: 'الغاز', sector: 'المرافق العامة', aliases: ['الغاز والتصنيع'] },
  '2081': { name: 'الخريف', sector: 'المرافق العامة' },
  '2082': { name: 'أكوا باور', sector: 'المرافق العامة', aliases: ['اكوا باور'] },
  '2083': { name: 'مرافق', sector: 'المرافق العامة' },
  '2084': { name: 'مياهنا', sector: 'المرافق العامة' },
  '2222': { name: 'أرامكو السعودية', sector: 'الطاقة', yieldPercent: 6.4, peRatio: 16.2, aliases: ['ارامكو', 'أرامكو'] },
  '2223': { name: 'لوبريف', sector: 'الطاقة', aliases: ['أرامكو لزيوت الأساس'] },
  '2380': { name: 'بترو رابغ', sector: 'الطاقة' },
  '2381': { name: 'الحفر العربية', sector: 'الطاقة' },
  '2382': { name: 'أديس', sector: 'الطاقة', aliases: ['أديس القابضة'] },
  '4030': { name: 'البحري', sector: 'الطاقة', aliases: ['النقل البحري'] },
  '4200': { name: 'الدريس', sector: 'الطاقة', aliases: ['الدريس للخدمات البترولية'] },
  '5110': { name: 'كهرباء السعودية', sector: 'المرافق العامة', yieldPercent: 4.2, peRatio: 18.0, aliases: ['السعودية للكهرباء', 'السعودية للطاقة', 'الكهرباء'] },

  // الاتصالات والتقنية والإعلام (Telecom, Software & Media)
  '4070': { name: 'تهامة', sector: 'الإعلام والترفيه' },
  '4071': { name: 'العربية', sector: 'الإعلام والترفيه' },
  '4072': { name: 'مجموعة إم بي سي', sector: 'الإعلام والترفيه' },
  '4210': { name: 'الأبحاث والإعلام', sector: 'الإعلام والترفيه' },
  '7010': { name: 'إس تي سي', sector: 'الاتصالات', yieldPercent: 5.3, peRatio: 14.8, aliases: ['الاتصالات السعودية', 'شركة الاتصالات السعودية', 'stc'] },
  '7020': { name: 'اتحاد اتصالات', sector: 'الاتصالات', aliases: ['موبايلي'] },
  '7030': { name: 'زين السعودية', sector: 'الاتصالات', aliases: ['زين'] },
  '7040': { name: 'عذيب للاتصالات', sector: 'الاتصالات', aliases: ['قو للاتصالات'] },
  '7200': { name: 'ام آي اس', sector: 'التطبيقات وخدمات التقنية', aliases: ['المعمر لأنظمة المعلومات'] },
  '7201': { name: 'بحر العرب', sector: 'التطبيقات وخدمات التقنية' },
  '7202': { name: 'سلوشنز', sector: 'التطبيقات وخدمات التقنية' },
  '7203': { name: 'علم', sector: 'التطبيقات وخدمات التقنية' },
  '7204': { name: 'توبي', sector: 'التطبيقات وخدمات التقنية', aliases: ['العرض المتقن'] },
  '7211': { name: 'أفالون فارما', sector: 'الأدوية' },

  // إنتاج الأغذية وتجزئة السلع (Food & Retail)
  '2050': { name: 'مجموعة صافولا', sector: 'إنتاج الأغذية', aliases: ['صافولا'] },
  '2100': { name: 'وفرة', sector: 'إنتاج الأغذية' },
  '2270': { name: 'سدافكو', sector: 'إنتاج الأغذية' },
  '2280': { name: 'المراعي', sector: 'إنتاج الأغذية', yieldPercent: 1.8, peRatio: 24.5 },
  '2281': { name: 'تنمية', sector: 'إنتاج الأغذية' },
  '2282': { name: 'نقي', sector: 'إنتاج الأغذية' },
  '2283': { name: 'المطاحن الأولى', sector: 'إنتاج الأغذية' },
  '2284': { name: 'المطاحن الحديثة', sector: 'إنتاج الأغذية' },
  '2285': { name: 'المطاحن العربية', sector: 'إنتاج الأغذية' },
  '2286': { name: 'المطاحن الرابعة', sector: 'إنتاج الأغذية' },
  '2287': { name: 'إنتاج', sector: 'إنتاج الأغذية', aliases: ['العربية للتنمية الزراعية'] },
  '4001': { name: 'أسواق ع العثيم', sector: 'تجزئة السلع الاستهلاكية', aliases: ['أسواق عبدالله العثيم', 'العثيم'] },
  '4003': { name: 'إكسترا', sector: 'تجزئة السلع الكمالية' },
  '4008': { name: 'ساكو', sector: 'تجزئة السلع الكمالية' },
  '4050': { name: 'ساسكو', sector: 'تجزئة السلع الكمالية' },
  '4051': { name: 'باعظيم', sector: 'تجزئة السلع الاستهلاكية' },
  '4061': { name: 'أنعام القابضة', sector: 'إنتاج الأغذية' },
  '4160': { name: 'ثمار', sector: 'تجزئة السلع الاستهلاكية' },
  '4161': { name: 'بن داود', sector: 'تجزئة السلع الاستهلاكية' },
  '4162': { name: 'المنجم', sector: 'تجزئة السلع الاستهلاكية' },
  '4163': { name: 'الدواء', sector: 'تجزئة السلع الاستهلاكية' },
  '4164': { name: 'النهدي', sector: 'تجزئة السلع الاستهلاكية', aliases: ['النهدي الطبية'] },
  '4165': { name: 'الماجد للعود', sector: 'تجزئة السلع الكمالية' },
  '4190': { name: 'جرير', sector: 'تجزئة السلع الكمالية', aliases: ['مكتبة جرير', 'جرير للتسويق'] },
  '4191': { name: 'أبو معطي', sector: 'تجزئة السلع الكمالية' },
  '4192': { name: 'السيف غاليري', sector: 'تجزئة السلع الكمالية' },
  '4193': { name: 'نايس ون', sector: 'تجزئة السلع الكمالية' },
  '6001': { name: 'حلواني إخوان', sector: 'إنتاج الأغذية' },
  '6002': { name: 'هرفي للأغذية', sector: 'الخدمات الاستهلاكية' },
  '6004': { name: 'كاتريون', sector: 'الخدمات التجارية والمهنية', aliases: ['التموين'] },
  '6010': { name: 'نادك', sector: 'إنتاج الأغذية' },
  '6012': { name: 'ريدان', sector: 'الخدمات الاستهلاكية' },
  '6013': { name: 'التطويرية الغذائية', sector: 'الخدمات الاستهلاكية' },
  '6014': { name: 'الآمار', sector: 'الخدمات الاستهلاكية', aliases: ['الآمار الغذائية'] },
  '6015': { name: 'أمريكانا', sector: 'الخدمات الاستهلاكية' },
  '6016': { name: 'برغرايززر', sector: 'الخدمات الاستهلاكية' },
  '6017': { name: 'جاهز', sector: 'الخدمات الاستهلاكية' },
  '6018': { name: 'الأندية الرياضية', sector: 'الخدمات الاستهلاكية' },
  '6020': { name: 'جاكو', sector: 'إنتاج الأغذية' },
  '6040': { name: 'تبوك الزراعية', sector: 'إنتاج الأغذية' },
  '6050': { name: 'الأسماك', sector: 'إنتاج الأغذية' },
  '6060': { name: 'الشرقية للتنمية', sector: 'إنتاج الأغذية' },
  '6070': { name: 'الجوف', sector: 'إنتاج الأغذية' },
  '6090': { name: 'جازادكو', sector: 'إنتاج الأغذية' },

  // الرعاية الصحية والأدوية (Healthcare & Pharma)
  '2070': { name: 'الدوائية', sector: 'الأدوية', aliases: ['سبيماكو'] },
  '2230': { name: 'الكيميائية', sector: 'الرعاية الصحية' },
  '4002': { name: 'المواساة', sector: 'الرعاية الصحية', aliases: ['المواساة للخدمات الطبية'] },
  '4004': { name: 'دله الصحية', sector: 'الرعاية الصحية' },
  '4005': { name: 'رعاية', sector: 'الرعاية الصحية' },
  '4007': { name: 'الحمادي', sector: 'الرعاية الصحية' },
  '4009': { name: 'المستشفى السعودي الألماني', sector: 'الرعاية الصحية', aliases: ['السعودي الألماني الصحية'] },
  '4013': { name: 'سليمان الحبيب', sector: 'الرعاية الصحية', yieldPercent: 1.6, peRatio: 42.0, aliases: ['الحبيب'] },
  '4014': { name: 'دار المعدات', sector: 'الرعاية الصحية' },
  '4015': { name: 'جمجوم فارما', sector: 'الأدوية' },
  '4016': { name: 'أفالون فارما', sector: 'الأدوية' },
  '4017': { name: 'فقيه الطبية', sector: 'الرعاية الصحية', aliases: ['مستشفى الدكتور سليمان فقيه'] },
  '4018': { name: 'الموسى', sector: 'الرعاية الصحية', aliases: ['الموسى الصحية'] },

  // الخدمات التجارية والنقل والسلع الرأسمالية (Services, Transport & Capital Goods)
  '1810': { name: 'سيرا', sector: 'الخدمات الاستهلاكية' },
  '1820': { name: 'مجموعة الحكير', sector: 'الخدمات الاستهلاكية' },
  '1830': { name: 'وقت اللياقة', sector: 'الخدمات الاستهلاكية', aliases: ['لجام للرياضة'] },
  '1831': { name: 'مهارة', sector: 'الخدمات التجارية والمهنية' },
  '1832': { name: 'صدر', sector: 'الخدمات التجارية والمهنية' },
  '1833': { name: 'الموارد', sector: 'الخدمات التجارية والمهنية' },
  '1834': { name: 'سماسكو', sector: 'الخدمات التجارية والمهنية', aliases: ['سماسكو للموارد البشرية'] },
  '1835': { name: 'تمكين', sector: 'الخدمات التجارية والمهنية', aliases: ['تمكين للموارد البشرية'] },
  '4031': { name: 'الخدمات الأرضية', sector: 'النقل' },
  '4040': { name: 'سابتكو', sector: 'النقل', aliases: ['النقل الجماعي'] },
  '4110': { name: 'باتك', sector: 'النقل' },
  '4140': { name: 'صادرات', sector: 'السلع الرأسمالية' },
  '4141': { name: 'العمران', sector: 'السلع الرأسمالية' },
  '4142': { name: 'كابلات الرياض', sector: 'السلع الرأسمالية', aliases: ['مجموعة كابلات الرياض'] },
  '4143': { name: 'تالكو', sector: 'السلع الرأسمالية' },
  '4260': { name: 'بدجت السعودية', sector: 'النقل' },
  '4261': { name: 'ذيب', sector: 'النقل' },
  '4262': { name: 'لومي', sector: 'النقل' },
  '4263': { name: 'سال', sector: 'النقل', aliases: ['سال السعودية للخدمات اللوجستية'] },
  '4264': { name: 'طيران ناس', sector: 'النقل', aliases: ['فلاي ناس', 'flynas'] },
  '4270': { name: 'طباعة وتغليف', sector: 'الخدمات التجارية والمهنية' },
  '4290': { name: 'الخليج للتدريب', sector: 'الخدمات الاستهلاكية' },
  '4291': { name: 'الوطنية للتعليم', sector: 'الخدمات الاستهلاكية' },
  '4292': { name: 'عطاء', sector: 'الخدمات الاستهلاكية' },

  // إدارة وتطوير العقارات (Real Estate)
  '4020': { name: 'العقارية', sector: 'إدارة وتطوير العقارات' },
  '4090': { name: 'طيبة', sector: 'إدارة وتطوير العقارات' },
  '4100': { name: 'مكة', sector: 'إدارة وتطوير العقارات' },
  '4150': { name: 'التعمير', sector: 'إدارة وتطوير العقارات' },
  '4220': { name: 'إعمار', sector: 'إدارة وتطوير العقارات' },
  '4230': { name: 'البحر الأحمر', sector: 'إدارة وتطوير العقارات' },
  '4250': { name: 'جبل عمر', sector: 'إدارة وتطوير العقارات' },
  '4300': { name: 'دار الأركان', sector: 'إدارة وتطوير العقارات' },
  '4310': { name: 'مدينة المعرفة', sector: 'إدارة وتطوير العقارات' },
  '4320': { name: 'الأندلس', sector: 'إدارة وتطوير العقارات' },
  '4321': { name: 'سينومي سنترز', sector: 'إدارة وتطوير العقارات', aliases: ['المراكز العربية'] },
  '4322': { name: 'رتال', sector: 'إدارة وتطوير العقارات' },
  '4323': { name: 'سمو', sector: 'إدارة وتطوير العقارات' },
  '4324': { name: 'بنان', sector: 'إدارة وتطوير العقارات' },
  '4325': { name: 'مسار', sector: 'إدارة وتطوير العقارات', aliases: ['أم القرى للتنمية والإعمار'] },

  // الصناديق العقارية المتداولة (REITs) والصناديق المتداولة (ETFs)
  '4330': { name: 'الرياض ريت', sector: 'الصناديق العقارية المتداولة' },
  '4331': { name: 'الجزيرة ريت', sector: 'الصناديق العقارية المتداولة', aliases: ['الجزيرة موطن ريت'] },
  '4332': { name: 'جدوى ريت الحرمين', sector: 'الصناديق العقارية المتداولة' },
  '4333': { name: 'تعليم ريت', sector: 'الصناديق العقارية المتداولة' },
  '4334': { name: 'المعذر ريت', sector: 'الصناديق العقارية المتداولة' },
  '4335': { name: 'مشاركة ريت', sector: 'الصناديق العقارية المتداولة' },
  '4336': { name: 'ملكية ريت', sector: 'الصناديق العقارية المتداولة' },
  '4337': { name: 'العزيزية ريت', sector: 'الصناديق العقارية المتداولة', aliases: ['سيغما ريت'] },
  '4338': { name: 'الأهلي ريت 1', sector: 'الصناديق العقارية المتداولة' },
  '4339': { name: 'دراية ريت', sector: 'الصناديق العقارية المتداولة' },
  '4340': { name: 'الراجحي ريت', sector: 'الصناديق العقارية المتداولة' },
  '4342': { name: 'جدوى ريت السعودية', sector: 'الصناديق العقارية المتداولة' },
  '4344': { name: 'سدكو كابيتال ريت', sector: 'الصناديق العقارية المتداولة' },
  '4345': { name: 'الإنماء ريت للتجزئة', sector: 'الصناديق العقارية المتداولة' },
  '4346': { name: 'ميفك ريت', sector: 'الصناديق العقارية المتداولة' },
  '4347': { name: 'بنيان ريت', sector: 'الصناديق العقارية المتداولة' },
  '4348': { name: 'الخبير ريت', sector: 'الصناديق العقارية المتداولة' },
  '4349': { name: 'الإنماء ريت الفندقي', sector: 'الصناديق العقارية المتداولة' },
  '4700': { name: 'الخبير للدخل المتنوع المتداول', sector: 'الصناديق الاستثمارية المتداولة' },
  '4701': { name: 'الخبير للنمو والدخل المتداول', sector: 'الصناديق الاستثمارية المتداولة' },
  '4703': { name: 'سدكو كابيتال متعدد الأصول المتداول', sector: 'الصناديق الاستثمارية المتداولة' },

  // التأمين والخدمات المالية (Insurance & Diversified Financials)
  '4080': { name: 'سناد القابضة', sector: 'الخدمات المالية' },
  '4081': { name: 'النايفات', sector: 'الخدمات المالية' },
  '4082': { name: 'مرنة', sector: 'الخدمات المالية' },
  '4130': { name: 'الباحة', sector: 'الخدمات المالية' },
  '4280': { name: 'المملكة', sector: 'الخدمات المالية', aliases: ['المملكة القابضة'] },
  '8010': { name: 'التعاونية', sector: 'التأمين' },
  '8012': { name: 'جزيرة تكافل', sector: 'التأمين' },
  '8020': { name: 'ملاذ للتأمين', sector: 'التأمين' },
  '8030': { name: 'ميدغلف للتأمين', sector: 'التأمين' },
  '8040': { name: 'مجموعة أليانز', sector: 'التأمين' },
  '8050': { name: 'سلامة', sector: 'التأمين' },
  '8060': { name: 'ولاء', sector: 'التأمين' },
  '8070': { name: 'الدرع العربي', sector: 'التأمين' },
  '8100': { name: 'سايكو', sector: 'التأمين' },
  '8120': { name: 'إتحاد الخليج الأهلية', sector: 'التأمين' },
  '8150': { name: 'أسيج', sector: 'التأمين' },
  '8160': { name: 'التأمين العربية', sector: 'التأمين' },
  '8170': { name: 'الاتحاد', sector: 'التأمين' },
  '8180': { name: 'الصقر للتأمين', sector: 'التأمين' },
  '8190': { name: 'المتحدة للتأمين', sector: 'التأمين' },
  '8200': { name: 'الإعادة السعودية', sector: 'التأمين' },
  '8210': { name: 'بوبا العربية', sector: 'التأمين', aliases: ['بوبا'] },
  '8230': { name: 'تكافل الراجحي', sector: 'التأمين' },
  '8240': { name: 'تشنب', sector: 'التأمين', aliases: ['تشب'] },
  '8250': { name: 'جي آي جي', sector: 'التأمين' },
  '8260': { name: 'الخليجية العامة', sector: 'التأمين' },
  '8270': { name: 'بروج للتأمين', sector: 'التأمين' },
  '8280': { name: 'العالمية', sector: 'التأمين' },
  '8300': { name: 'الوطنية', sector: 'التأمين' },
  '8310': { name: 'أمانة للتأمين', sector: 'التأمين' },
  '8311': { name: 'عناية', sector: 'التأمين' },
  '8313': { name: 'رسن', sector: 'التأمين' },
};

function normalizeArabicText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\s+/g, ' ');
}

export function normalizeTadawulCode(symbol: string): string | null {
  const cleaned = symbol.trim().toUpperCase().replace(/\.SR$/i, '');
  return /^\d{4}$/.test(cleaned) ? cleaned : null;
}

export function findTadawulCompanyByCode(symbol: string): TadawulCompanyInfo | null {
  const code = normalizeTadawulCode(symbol);
  if (!code) return null;
  const entry = TADAWUL_COMPANIES[code];
  if (!entry) return null;
  return { code, ...entry };
}

function matchesWholeArabicPhrase(haystack: string, needle: string): boolean {
  if (!needle) return false;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`).test(haystack);
}

export function findTadawulCompanyByArabicQuery(query: string): TadawulCompanyInfo | null {
  const code = normalizeTadawulCode(query);
  if (code) {
    return findTadawulCompanyByCode(code);
  }

  const normalizedQuery = normalizeArabicText(query);
  if (normalizedQuery.length < 2) return null;

  // Prefer exact name/alias match first, then longest safe partial/word-boundary match
  let bestPartial: { info: TadawulCompanyInfo; score: number } | null = null;
  for (const [entryCode, entry] of Object.entries(TADAWUL_COMPANIES)) {
    const candidates = [entry.name, ...(entry.aliases ?? [])].map(normalizeArabicText);
    if (candidates.some((c) => c === normalizedQuery)) {
      return { code: entryCode, ...entry };
    }
    for (const c of candidates) {
      if (c.length < 2) continue;
      if (c.includes(normalizedQuery)) {
        const score = normalizedQuery.length * 10 - (c.length - normalizedQuery.length);
        if (!bestPartial || score > bestPartial.score) {
          bestPartial = { info: { code: entryCode, ...entry }, score };
        }
      } else if (matchesWholeArabicPhrase(normalizedQuery, c)) {
        const score = c.length * 10;
        if (!bestPartial || score > bestPartial.score) {
          bestPartial = { info: { code: entryCode, ...entry }, score };
        }
      }
    }
  }
  return bestPartial?.info ?? null;
}

const SECTOR_TRANSLATIONS: Record<string, string> = {
  finance: 'المصارف والخدمات المالية',
  'energy minerals': 'الطاقة',
  'non-energy minerals': 'المواد الأساسية',
  'process industries': 'المواد الأساسية',
  communications: 'الاتصالات',
  utilities: 'المرافق العامة',
  'health services': 'الرعاية الصحية',
  'health technology': 'الأدوية والرعاية الصحية',
  'consumer non-durables': 'إنتاج الأغذية',
  'consumer durables': 'السلع طويلة الأجل',
  'consumer services': 'الخدمات الاستهلاكية',
  'retail trade': 'تجزئة السلع',
  'distribution services': 'الخدمات التجارية والمهنية',
  'commercial services': 'الخدمات التجارية والمهنية',
  transportation: 'النقل',
  'producer manufacturing': 'السلع الرأسمالية',
  'industrial services': 'السلع الرأسمالية',
  'technology services': 'التطبيقات وخدمات التقنية',
  'electronic technology': 'التطبيقات وخدمات التقنية',
  'real estate': 'إدارة وتطوير العقارات',
  miscellaneous: 'السوق السعودي',
};

export function translateTadawulSector(rawSector?: string): string {
  if (!rawSector || !rawSector.trim()) return 'السوق السعودي';
  const trimmed = rawSector.trim();
  // Already Arabic
  if (/[\u0600-\u06FF]/.test(trimmed)) return trimmed;
  return SECTOR_TRANSLATIONS[trimmed.toLowerCase()] ?? 'السوق السعودي';
}

/**
 * Parses official Saudi Exchange (saudiexchange.sa) ThemeSearchUtilityServlet JSON payload
 * into a code -> { name, sector } map using the official Arabic trading/company name.
 */
export function parseTadawulServletCompanies(
  payload: unknown
): Map<string, { name: string; sector?: string }> {
  const map = new Map<string, { name: string; sector?: string }>();
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === 'object'
    ? (
        (payload as Record<string, unknown>).companies ??
        (payload as Record<string, unknown>).data ??
        (payload as Record<string, unknown>).items ??
        []
      )
    : [];

  if (!Array.isArray(list)) return map;

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const rawCode = String(
      row.symbol ?? row.companyRef ?? row.companyCode ?? row.code ?? ''
    ).trim();
    const code = normalizeTadawulCode(rawCode);
    if (!code) continue;

    const rawName = String(
      row.tradingNameAr ??
        row.companyShortNameAr ??
        row.companyNameAr ??
        row.nameAr ??
        row.tradingName ??
        row.name ??
        ''
    ).trim();

    if (!rawName || !/[\u0600-\u06FF]/.test(rawName)) continue;

    const rawSector = String(row.sectorNameAr ?? row.sector ?? '').trim();
    map.set(code, {
      name: rawName,
      sector: rawSector && /[\u0600-\u06FF]/.test(rawSector) ? rawSector : undefined,
    });
  }

  return map;
}

/**
 * Extracts the official Arabic Tadawul company name from Google Finance Arabic quote HTML
 * (e.g. `<title>سعر سهم &quot;أكوا باور&quot;‏ (2082) وآخر الأخبار...</title>` -> `أكوا باور`).
 */
export function extractGoogleFinanceArabicName(html: string): string | null {
  const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
  if (!titleMatch?.[1]) return null;

  const decoded = titleMatch[1]
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();

  const quotedMatch = decoded.match(/"([^"]+)"/);
  const candidate = quotedMatch?.[1]?.trim();
  if (!candidate || candidate.length < 2) return null;
  if (!/[\u0600-\u06FF]/.test(candidate)) return null;
  return candidate;
}
