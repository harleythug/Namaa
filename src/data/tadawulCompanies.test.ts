import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractGoogleFinanceArabicName,
  findTadawulCompanyByArabicQuery,
  findTadawulCompanyByCode,
  parseTadawulServletCompanies,
  translateTadawulSector,
} from './tadawulCompanies';

test('findTadawulCompanyByCode resolves official Tadawul Arabic names with or without .SR', () => {
  assert.equal(findTadawulCompanyByCode('1120')?.name, 'الراجحي');
  assert.equal(findTadawulCompanyByCode('1120.SR')?.name, 'الراجحي');
  assert.equal(findTadawulCompanyByCode('2222')?.name, 'أرامكو السعودية');
  assert.equal(findTadawulCompanyByCode('7010')?.name, 'إس تي سي');
  assert.equal(findTadawulCompanyByCode('1150')?.name, 'الإنماء');
  assert.equal(findTadawulCompanyByCode('4190')?.name, 'جرير');
  assert.equal(findTadawulCompanyByCode('4330')?.name, 'الرياض ريت');
  assert.equal(findTadawulCompanyByCode('AAPL'), null);
});

test('findTadawulCompanyByArabicQuery matches official names and aliases regardless of Alef/Hamza forms', () => {
  assert.equal(findTadawulCompanyByArabicQuery('ارامكو')?.code, '2222');
  assert.equal(findTadawulCompanyByArabicQuery('مصرف الراجحي')?.code, '1120');
  assert.equal(findTadawulCompanyByArabicQuery('اكوا باور')?.code, '2082');
  assert.equal(findTadawulCompanyByArabicQuery('مكتبة جرير')?.code, '4190');
  assert.equal(findTadawulCompanyByArabicQuery('بنك الرياض')?.code, '1010');
});

test('parseTadawulServletCompanies extracts Arabic names from official saudiexchange.sa JSON', () => {
  const map = parseTadawulServletCompanies([
    { symbol: '1120', tradingNameAr: 'الراجحي', sectorNameAr: 'المصارف' },
    { companyRef: '2082', companyShortNameAr: 'أكوا باور', sectorNameAr: 'المرافق العامة' },
    { symbol: '9999', tradingNameAr: 'English Only' },
  ]);

  assert.equal(map.get('1120')?.name, 'الراجحي');
  assert.equal(map.get('1120')?.sector, 'المصارف');
  assert.equal(map.get('2082')?.name, 'أكوا باور');
  assert.equal(map.has('9999'), false);
});

test('extractGoogleFinanceArabicName parses Arabic Tadawul titles and ignores generic pages', () => {
  const validHtml =
    '<html><head><title>سعر سهم &quot;الشركة الوطنية للبناء والتسويق&quot;‏ (9510) وآخر الأخبار المتعلقة به في Google Finance</title></head></html>';
  assert.equal(extractGoogleFinanceArabicName(validHtml), 'الشركة الوطنية للبناء والتسويق');

  const genericHtml = '<html><head><title>Google Finance</title></head></html>';
  assert.equal(extractGoogleFinanceArabicName(genericHtml), null);
});

test('translateTadawulSector translates English feed sectors to official Arabic Tadawul sectors', () => {
  assert.equal(translateTadawulSector('Finance'), 'المصارف والخدمات المالية');
  assert.equal(translateTadawulSector('Energy Minerals'), 'الطاقة');
  assert.equal(translateTadawulSector('المصارف'), 'المصارف');
  assert.equal(translateTadawulSector(''), 'السوق السعودي');
});
