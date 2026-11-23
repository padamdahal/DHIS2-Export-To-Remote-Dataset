import React, { useState } from 'react';
import { ArrowRight, FileCode2, Play } from 'lucide-react';
import type { BsPeriodOption, DatasetTemplateEntry, OrgUnitNode } from '../types/hmis';

interface QuickUserGuideProps {
  selectedDataset: DatasetTemplateEntry | null;
  selectedOrgUnit: OrgUnitNode | null;
  selectedPeriod: BsPeriodOption | null;
  canLoad: boolean;
  onQuickLoad: () => void;
}

export function QuickUserGuide({
  selectedDataset,
  selectedOrgUnit,
  selectedPeriod,
  canLoad,
  onQuickLoad,
}: QuickUserGuideProps) {
  const [lang, setLang] = useState<'en' | 'ne'>('en');

  return (
    <div className="max-w-3xl space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="space-y-1">
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              HMIS Capture-to-Aggregate Verification Workspace
            </h1>
            <p className="text-sm text-slate-600">
              Load local plain-HTML dataset templates without logging into the remote HMIS, verify
              individual Program Indicator counts for the current or any past Bikram Sambat month,
              and submit finalized aggregate JSON payloads.
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md shrink-0">
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                lang === 'en' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => setLang('ne')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                lang === 'ne' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              नेपाली
            </button>
          </div>
        </div>

        {/* Ready-to-Load Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 py-1">
          <div className="space-y-0.5">
            <div className="text-xs text-slate-500">Local HTML Template</div>
            <div className="text-sm font-semibold text-slate-900 truncate">
              {selectedDataset ? selectedDataset.code : 'Not selected'}
            </div>
            <div className="text-xs text-slate-500 truncate">
              {selectedDataset ? selectedDataset.file : 'Select from sidebar'}
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-xs text-slate-500">Organisation Unit</div>
            <div className="text-sm font-semibold text-slate-900 truncate">
              {selectedOrgUnit ? selectedOrgUnit.displayName : 'Not selected'}
            </div>
            <div className="text-xs font-mono text-slate-500 tabular-nums">
              {selectedOrgUnit
                ? selectedOrgUnit.code
                  ? `Code: ${selectedOrgUnit.code}`
                  : 'No HMIS code'
                : 'Choose in left tree'}
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="text-xs text-slate-500">Reporting Period (BS)</div>
            <div className="text-sm font-semibold text-slate-900">
              {selectedPeriod ? selectedPeriod.label : '—'}
            </div>
            <div className="text-xs text-slate-500">
              {selectedPeriod?.isCurrent
                ? 'Current month · Verification only'
                : 'Past month · Submittable'}
            </div>
          </div>
        </div>

        <div className="pt-1 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={!canLoad}
            onClick={onQuickLoad}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#147CD7] hover:bg-[#0D5FA8] rounded-md transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4" />
            Load Template &amp; Fetch Field Data
          </button>
          {!selectedOrgUnit && (
            <span className="text-xs text-slate-500">
              Select a health facility in the Organisation Unit tree on the left to begin.
            </span>
          )}
        </div>
      </div>

      {/* Bilingual Quick User Guide (Preserving Original Nepali Guidance) */}
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">
          {lang === 'en' ? 'Quick User Guide' : 'प्रयोगकर्ता मार्गदर्शन (Quick User Guide)'}
        </h2>

        {lang === 'en' ? (
          <ol className="space-y-3 text-sm text-slate-700">
            <li className="flex gap-3">
              <span className="font-mono text-xs font-semibold text-[#147CD7] pt-0.5 tabular-nums">01.</span>
              <div>
                <strong className="font-semibold text-slate-900">No Target Login Required to Verify</strong>
                <p className="text-xs text-slate-600 mt-0.5">
                  Dataset templates are loaded directly from local plain-HTML files in{' '}
                  <code className="font-mono">/public/templates/</code>. Choose a template, pick your
                  Organisation Unit, and select any Bikram Sambat month—including the current month.
                </p>
              </div>
            </li>
            <li className="flex gap-3">
              <span className="font-mono text-xs font-semibold text-[#147CD7] pt-0.5 tabular-nums">02.</span>
              <div>
                <strong className="font-semibold text-slate-900">Granular One-by-One Field Fetching</strong>
                <p className="text-xs text-slate-600 mt-0.5">
                  Each <code className="font-mono">dataElementUid-categoryOptionComboUid-val</code> input is
                  queried individually from local DHIS2 analytics. Failed requests are flagged directly in
                  the form and audit table with one-click retry, without blocking submission.
                </p>
              </div>
            </li>
            <li className="flex gap-3">
              <span className="font-mono text-xs font-semibold text-[#147CD7] pt-0.5 tabular-nums">03.</span>
              <div>
                <strong className="font-semibold text-slate-900">Submit Closed Months with Credentials or PAT</strong>
                <p className="text-xs text-slate-600 mt-0.5">
                  When a past (non-current) BS month is selected, click <strong>Submit to HMIS</strong>, enter
                  your target HMIS server URL (with smart autocorrect and history), authenticate via Username/Password
                  or Personal Access Token (PAT), review any prior-submission warning, and send the complete DHIS2 JSON payload.
                </p>
              </div>
            </li>
          </ol>
        ) : (
          <ol className="space-y-3 text-sm text-slate-700">
            <li className="flex gap-3">
              <span className="font-mono text-xs font-semibold text-[#147CD7] pt-0.5 tabular-nums">०१.</span>
              <div>
                <strong className="font-semibold text-slate-900">लगइन बिना नै डाटासेट हेर्नुहोस् र जाँच गर्नुहोस्</strong>
                <p className="text-xs text-slate-600 mt-0.5">
                  डाटासेट टेम्प्लेटहरू स्थानीय HTML फाइलबाट सिधै लोड हुन्छन्। बायाँपट्टिबाट आवश्यक डाटासेट,
                  आफ्नो स्वास्थ्य संस्था र रिपोर्टिङ अवधि (चालु महिना समेत) छान्नुहोस्।
                </p>
              </div>
            </li>
            <li className="flex gap-3">
              <span className="font-mono text-xs font-semibold text-[#147CD7] pt-0.5 tabular-nums">०२.</span>
              <div>
                <strong className="font-semibold text-slate-900">प्रत्येक फिल्डको छुट्टाछुट्टै डाटा लोड</strong>
                <p className="text-xs text-slate-600 mt-0.5">
                  Load बटनमा क्लिक गरेपछि प्रत्येक इनपुट फिल्डको डाटा एक-एक गरी स्थानीय प्रणालीबाट
                  तानिन्छ। कुनै फिल्ड असफल भएमा रातो चिन्ह देखाइन्छ र पुनः प्रयास (Retry) गर्न सकिन्छ।
                </p>
              </div>
            </li>
            <li className="flex gap-3">
              <span className="font-mono text-xs font-semibold text-[#147CD7] pt-0.5 tabular-nums">०३.</span>
              <div>
                <strong className="font-semibold text-slate-900">विगतको महिनाको डाटा HMIS मा पठाउनुहोस्</strong>
                <p className="text-xs text-slate-600 mt-0.5">
                  चालु महिनाबाहेक अघिल्ला महिनाहरूका लागि Submit to HMIS क्लिक गरी HMIS URL तथा
                  प्रयोगकर्ता नाम/पासवर्ड वा PAT प्रविष्ट गर्नुहोस्। पहिले नै पठाइएको भए मिति र प्रयोगकर्ता
                  सहित चेतावनी देखाइनेछ र पुनः पठाउन (Re-submit) मिल्नेछ।
                </p>
              </div>
            </li>
          </ol>
        )}

        <div className="pt-3 border-t border-slate-100 flex items-start gap-2.5 text-xs text-slate-600">
          <FileCode2 className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
          <span>
            <strong>Adding new local templates:</strong> Place any exported DHIS2 plain HTML form in{' '}
            <code className="font-mono">/public/templates/</code> and add an entry to{' '}
            <code className="font-mono">/public/templates/registry.json</code>, or use{' '}
            <strong>Open local .html file</strong> in the sidebar for immediate testing.
          </span>
          <ArrowRight className="w-3.5 h-3.5 text-slate-300 shrink-0 mt-0.5 hidden sm:block" />
        </div>
      </div>
    </div>
  );
}
