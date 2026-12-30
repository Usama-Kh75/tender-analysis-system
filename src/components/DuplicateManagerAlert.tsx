import React from 'react';
import type { TenderProject } from '../types/tender';
import { duplicateManagers } from '../utils/duplicateManagers';
import { OfficialText } from './OfficialText';

// مدير مفوض في أكثر من عطاء: عرض فقط، لا يُطبع، والقرار للجنة
export const DuplicateManagerAlert: React.FC<{ project: TenderProject }> = ({ project }) => (
  <>
    {duplicateManagers(project).map(g => (
      <div key={g.bidders[0].id} role="status" className="no-print print:hidden mb-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-900 leading-relaxed">
        <span aria-hidden="true">⚠ </span>
        المدير المفوض (<bdi>{g.manager}</bdi>) مسجَّل في أكثر من عطاء:{' '}
        {g.bidders.map((b, i) => <React.Fragment key={b.id}>{i > 0 && '، '}<bdi>{b.name}</bdi>{b.excluded && ' (مستبعد)'}</React.Fragment>)}.
        {' '}تُستبعد جميع تلك العطاءات في المناقصة غير المجزأة، والقرار للجنة: اختر الشركة ثم اضغط «استبعاد العطاء» في تبويب «العطاءات والتدقيق».
        <OfficialText legalKey="art10_1_y" />
      </div>
    ))}
  </>
);
