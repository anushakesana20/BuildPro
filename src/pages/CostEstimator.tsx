import { useState, useEffect, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useProject } from '@/context/ProjectContext';
import PlanRequired from '@/components/PlanRequired';
import { saveProjectBundle } from '@/utils/projectPersistence';
import { calculatePlanQuantities } from '@/utils/floorplan/quantities';
import { calculateMaterials, calculateLabour, calculateTotalCost, labourRatesFromGov, formatCurrency } from '@/utils/costEngine';
import { useGovReferenceRates } from '@/hooks/useGovReferenceRates';
import { describeTrainingRows, predictCostMl, retrainMl, type MlPrediction } from '@/lib/mlApi';
import RateSourceBadge from '@/components/RateSourceBadge';
import { LayoutGrid, Box, Save, Download, AlertCircle, TrendingUp, Package, HardHat, Wallet } from 'lucide-react';
import { PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import type { MaterialItem, LabourItem } from '@/types';
import { useMaterialRates } from '@/hooks/useMaterialRates';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';

export default function CostEstimator() {
  const { project, plot, requirements, houseType, floorPlans, generatePlans, plansUpToDate, markSaved, isGenerating } = useProject();
  const { session } = useAuth();
  const navigate = useNavigate();
  const [materials, setMaterials] = useState<MaterialItem[]>([]);
  const [labour, setLabour] = useState<LabourItem[]>([]);
  const [otherCost, setOtherCost] = useState(50000);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [mlPrediction, setMlPrediction] = useState<MlPrediction | null>(null);
  const [retraining, setRetraining] = useState(false);
  const [mlNote, setMlNote] = useState<string | null>(null);
  const [mlError, setMlError] = useState<string | null>(null);
  const { rateSet, loading: ratesLoading, error: ratesError, reload: reloadRates } = useMaterialRates(plot.location);
  const gov = useGovReferenceRates();
  const labourRates = useMemo(() => labourRatesFromGov(gov.rows, gov.origin), [gov.rows, gov.origin]);
  const ratesReady = !ratesLoading && gov.origin !== 'loading';
  const [mlLoading, setMlLoading] = useState(false);

  const builtUpArea = project?.builtup_area_sqft || 0;

  useEffect(() => {
    if (builtUpArea > 0 && ratesReady) {
      // quantities come from the drawn plan; every rate comes from Materials & Rates (materials table) and the Labour Rates (government reference table)
      setMaterials(calculateMaterials(builtUpArea, calculatePlanQuantities(floorPlans), rateSet));
      setLabour(calculateLabour(builtUpArea, plot.floors, labourRates));
    }
  }, [builtUpArea, plot.floors, floorPlans, rateSet, labourRates, ratesReady]);

  const totals = calculateTotalCost(materials, labour, otherCost);

  const handleSave = async () => {
    if (!session) {
      navigate('/login');
      return;
    }
    setSaveError('');
    setSaving(true);
    try {
      if (!project) throw new Error('There is no project to save.');
      if (!plansUpToDate) throw new Error('The floor plan no longer matches your inputs. Regenerate it before saving.');
      if (totals.incomplete) throw new Error(`The estimate is incomplete: no usable rate for ${totals.missing.join(', ')}. Add or correct the rate under Materials & Rates, then try again.`);
      const { projectId } = await saveProjectBundle(supabase, {
        userId: session.user.id,
        project,
        floorPlans,
        status: 'estimated',
        cost: {
          material_cost: totals.materialCost,
          labour_cost: totals.labourCost,
          other_cost: otherCost,
          total_cost: totals.totalCost,
          material_breakdown: materials,
          labour_breakdown: labour,
          model_source: 'plan-takeoff',
          model_version: 'takeoff-v1',
          prediction_metadata: {
            rates: { stored_rates_used: rateSet.usedCount, market_verified: rateSet.verifiedCount, oldest_rate_update: rateSet.oldestUpdate, labour_rates: 'government reference (A.P. SoR 2026-27)', labour_rates_origin: labourRates.origin },
            ...(mlPrediction ? { experimental_ml_prediction: { model_version: mlPrediction.model_version, total: mlPrediction.predicted_total_cost, synthetic_data: mlPrediction.data_is_synthetic } } : {}),
          },
        },
      });
      markSaved(projectId);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err) {
      setSaved(false);
      setSaveError(err instanceof Error ? err.message : 'Failed to save project. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleMlPredict = async () => {
    setMlError(null); setMlNote(null); setMlPrediction(null);
    if (builtUpArea <= 0) { setMlError('Generate a floor plan first so the built-up area is known.'); return; }
    setMlLoading(true);
    try {
      setMlPrediction(await predictCostMl({
        plot_length_ft: plot.length_ft, plot_width_ft: plot.width_ft, floors: plot.floors, house_type: houseType,
        bedrooms: requirements.bedrooms, bathrooms: requirements.bathrooms, builtup_area_sqft: builtUpArea,
      }));
    } catch (err) {
      setMlError(err instanceof Error ? err.message : 'Prediction failed.');   // the real reason; no made-up number
    } finally { setMlLoading(false); }
  };

  const handleRetrain = async () => {
    setMlError(null); setMlNote(null); setRetraining(true);
    try {
      const r = await retrainMl();
      setMlNote(`Retrained model ${r.model_version}: MAE ₹${Math.round(r.metrics.mae).toLocaleString('en-IN')}, R² ${r.metrics.r2.toFixed(3)} (measured on ${r.metrics.test_rows} unseen test rows). Run the prediction again.`);
      setMlPrediction(null);
    } catch (err) { setMlError(err instanceof Error ? err.message : 'Retraining failed.'); }
    finally { setRetraining(false); }
  };

  const handleDownload = () => {
    const report = {
      projectName: project?.name || 'Untitled Project',
      plotDimensions: `${plot.length_ft} x ${plot.width_ft} ft`,
      houseType,
      floors: plot.floors,
      builtUpArea: `${builtUpArea} sq ft`,
      materials,
      labour,
      summary: totals,
      rateSources: { materials: 'Materials & Rates table', labour: 'Government reference labour rates (A.P. SoR 2026-27)' },
      incomplete: totals.incomplete,
      disclaimer: 'This is an approximate estimate and not a final construction quotation.',
      generatedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.download = `${project?.name || 'project'}-cost-estimate.json`;
    link.href = URL.createObjectURL(blob);
    link.click();
  };

  if (!plansUpToDate) return <PlanRequired what="the cost estimate" />;

  const pieData = [
    { name: 'Materials', value: totals.materialCost, color: '#d97706' },
    { name: 'Labour', value: totals.labourCost, color: '#0ea5e9' },
    { name: 'Other', value: otherCost, color: '#16a34a' },
  ];

  const labourBarData = labour.map(l => ({ name: l.name, cost: l.cost ?? 0 }));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <div className="text-sm text-amber-600 font-medium mb-1">Step 6</div>
          <h1 className="text-3xl font-bold text-stone-900">Construction Cost Estimate</h1>
          <p className="text-stone-600 mt-1">
            {project?.name || 'Untitled'} · {plot.length_ft} × {plot.width_ft} ft · {houseType} · {plot.floors} floor{plot.floors > 1 ? 's' : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => navigate('/plan/floor-plan')} className="flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-sm bg-white border border-stone-300 text-stone-700 hover:bg-stone-50">
            <LayoutGrid className="w-4 h-4" /> 2D Plan
          </button>
          <button onClick={() => navigate('/plan/3d')} className="flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-sm bg-white border border-stone-300 text-stone-700 hover:bg-stone-50">
            <Box className="w-4 h-4" /> 3D
          </button>
          <button onClick={handleDownload} className="flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-sm bg-white border border-stone-300 text-stone-700 hover:bg-stone-50">
            <Download className="w-4 h-4" /> Export
          </button>
          <button onClick={handleSave} disabled={saving || isGenerating} className="disabled:opacity-60 flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-sm bg-amber-600 text-white hover:bg-amber-700">
            <Save className="w-4 h-4" /> Save Project
          </button>
        </div>
      </div>

      {saved && (
        <div className="mb-4 bg-green-50 border border-green-200 rounded-lg p-3 text-sm text-green-700">
          Project saved successfully! Find it in My Projects.
        </div>
      )}
      {saveError && (
        <div className="mb-4 bg-red-50 border border-red-200 rounded-lg p-3 flex items-start gap-2">
          <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
          <p className="text-sm text-red-700">{saveError}</p>
        </div>
      )}

      <div className="mb-4 rounded-lg border border-stone-200 bg-white p-4 text-sm text-stone-700 space-y-1">
        <p><strong>Where the rates come from.</strong> Material rates: the <Link to="/materials" className="underline">Materials &amp; Rates</Link> table (administrator-maintained, location-specific row first). Labour day rates: the government reference labour rates (A.P. Common SoR 2026-27). Change a rate there and this estimate recalculates.</p>
        <p className="text-xs text-stone-500">Government reference rates are schedule rates, not market prices. No daily market wage benchmark or contractor quotation is recorded in BuildPro, so none is used. Rates marked “Planning default” are BuildPro starting values, not market quotes.</p>
        {gov.origin === 'bundled' && <p className="text-xs text-amber-700">{gov.notice} (These are the same government figures, bundled with the app.)</p>}
      </div>
      {ratesError && (
        <div role="alert" className="mb-4 bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">
          Material rates could not be loaded: {ratesError} No substitute rates are used, so material costs show “Unavailable”. <button onClick={reloadRates} className="underline">Try again</button>
        </div>
      )}
      {!ratesLoading && totals.incomplete && (
        <div role="alert" className="mb-4 bg-amber-50 border border-amber-300 rounded-lg p-3 text-sm text-amber-900">
          <strong>Incomplete estimate.</strong> No usable rate for: {totals.missing.join(', ')}. Totals below include only the priced lines and cannot be saved until the rates exist.
        </div>
      )}

      {/* Summary cards */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <div className="bg-white rounded-xl border border-stone-200 p-5">
          <Package className="w-8 h-8 text-amber-600 mb-2" />
          <p className="text-xs text-stone-500">Material Cost</p>
          <p className="text-xl font-bold text-stone-900">{formatCurrency(totals.materialCost)}</p>
        </div>
        <div className="bg-white rounded-xl border border-stone-200 p-5">
          <HardHat className="w-8 h-8 text-sky-600 mb-2" />
          <p className="text-xs text-stone-500">Labour Cost</p>
          <p className="text-xl font-bold text-stone-900">{formatCurrency(totals.labourCost)}</p>
        </div>
        <div className="bg-white rounded-xl border border-stone-200 p-5">
          <Wallet className="w-8 h-8 text-green-600 mb-2" />
          <p className="text-xs text-stone-500">Other Cost</p>
          <input
            type="number"
            value={otherCost}
            onChange={e => setOtherCost(parseFloat(e.target.value) || 0)}
            className="text-xl font-bold text-stone-900 bg-transparent border-b border-stone-200 w-full outline-none focus:border-amber-500"
          />
        </div>
        <div className="bg-amber-600 rounded-xl p-5 text-white">
          <TrendingUp className="w-8 h-8 mb-2" />
          <p className="text-xs text-amber-100">Estimated Total{totals.incomplete ? ' (incomplete)' : ''}</p>
          <p className="text-2xl font-bold">{formatCurrency(totals.totalCost)}</p>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6 mb-6">
        {/* Cost breakdown chart */}
        <div className="bg-white rounded-xl border border-stone-200 p-5">
          <h3 className="font-semibold text-stone-900 mb-4">Cost Distribution</h3>
          <ResponsiveContainer width="100%" height={250}>
            <PieChart>
              <Pie data={pieData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={90} label={(entry: any) => entry.name}>
                {pieData.map((entry, i) => <Cell key={i} fill={entry.color} />)}
              </Pie>
              <Tooltip formatter={(v: number) => formatCurrency(v)} />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </div>

        {/* Labour cost chart */}
        <div className="bg-white rounded-xl border border-stone-200 p-5">
          <h3 className="font-semibold text-stone-900 mb-4">Labour Cost by Trade</h3>
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={labourBarData}>
              <XAxis dataKey="name" tick={{ fontSize: 10 }} angle={-20} textAnchor="end" height={50} />
              <YAxis tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`} tick={{ fontSize: 10 }} />
              <Tooltip formatter={(v: number) => formatCurrency(v)} />
              <Bar dataKey="cost" fill="#0ea5e9" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Materials table */}
      <div className="bg-white rounded-xl border border-stone-200 p-5 mb-6">
        <h3 className="font-semibold text-stone-900 mb-4">Material Estimate</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-left text-stone-500">
                <th className="py-2 pr-4">Material</th>
                <th className="py-2 pr-4">Unit</th>
                <th className="py-2 pr-4">Quantity</th>
                <th className="py-2 pr-4">Rate (₹)</th>
                <th className="py-2 pr-4">Rate source</th>
                <th className="py-2 pr-4 text-right">Cost (₹)</th>
              </tr>
            </thead>
            <tbody>
              {materials.map(m => (
                <tr key={m.name} className="border-b border-stone-100 align-top">
                  <td className="py-2.5 pr-4 font-medium text-stone-800">{m.name}</td>
                  <td className="py-2.5 pr-4 text-stone-600">{m.unit}</td>
                  <td className="py-2.5 pr-4 text-stone-600">{m.quantity.toLocaleString('en-IN')}</td>
                  <td className="py-2.5 pr-4 text-stone-800">{m.rate === null ? '—' : m.rate.toLocaleString('en-IN')}</td>
                  <td className="py-2.5 pr-4"><RateSourceBadge info={m.rateInfo} problem={m.rateProblem} /></td>
                  <td className="py-2.5 pr-4 text-right font-medium text-stone-900">{m.cost === null ? 'Unavailable' : formatCurrency(m.cost)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-stone-300">
                <td colSpan={5} className="py-2.5 font-semibold text-stone-700">Total Material Cost{totals.incomplete ? ' (priced lines only)' : ''}</td>
                <td className="py-2.5 text-right font-bold text-stone-900">{formatCurrency(totals.materialCost)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Labour table */}
      <div className="bg-white rounded-xl border border-stone-200 p-5 mb-6">
        <h3 className="font-semibold text-stone-900 mb-4">Labour Estimate</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-left text-stone-500">
                <th className="py-2 pr-4">Trade</th>
                <th className="py-2 pr-4">Category</th>
                <th className="py-2 pr-4">Days</th>
                <th className="py-2 pr-4">Workers</th>
                <th className="py-2 pr-4">Rate/Day (₹)</th>
                <th className="py-2 pr-4">Rate source</th>
                <th className="py-2 pr-4 text-right">Cost (₹)</th>
              </tr>
            </thead>
            <tbody>
              {labour.map(l => (
                <tr key={l.name} className="border-b border-stone-100 align-top">
                  <td className="py-2.5 pr-4 font-medium text-stone-800">{l.name}</td>
                  <td className="py-2.5 pr-4 text-stone-600">{l.category}</td>
                  <td className="py-2.5 pr-4 text-stone-600">{l.days}</td>
                  <td className="py-2.5 pr-4 text-stone-600">{l.workers}</td>
                  <td className="py-2.5 pr-4 text-stone-800">{l.rate === null ? '—' : l.rate.toLocaleString('en-IN')}</td>
                  <td className="py-2.5 pr-4"><RateSourceBadge info={l.rateInfo} problem={l.rateProblem} /></td>
                  <td className="py-2.5 pr-4 text-right font-medium text-stone-900">{l.cost === null ? 'Unavailable' : formatCurrency(l.cost)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-stone-300">
                <td colSpan={6} className="py-2.5 font-semibold text-stone-700">Total Labour Cost{totals.incomplete ? ' (priced lines only)' : ''}</td>
                <td className="py-2.5 text-right font-bold text-stone-900">{formatCurrency(totals.labourCost)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* ML Prediction: separate from the rate-based estimate above */}
      <div className="bg-white rounded-xl border border-stone-200 p-5 mb-6">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <h3 className="font-semibold text-stone-900">Machine-learning prediction <span className="ml-2 text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 align-middle">EXPERIMENTAL</span></h3>
            <p className="text-sm text-stone-500 max-w-2xl">A Random Forest model, by default trained on a <strong>synthetic</strong> 500-record dataset that covers every house type (no real project costs are included unless you add them). It is a separate cross-check only: it does not change the quantity × rate estimate above and is not a quotation.</p>
          </div>
          <div className="flex gap-2">
            <button onClick={handleRetrain} disabled={retraining || mlLoading} className="px-4 py-2 rounded-lg font-medium text-sm bg-white border border-stone-300 text-stone-700 hover:bg-stone-50 disabled:opacity-50">{retraining ? 'Retraining…' : 'Retrain model'}</button>
            <button onClick={handleMlPredict} disabled={mlLoading || retraining} className="flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-sm bg-stone-800 text-white hover:bg-stone-900 disabled:opacity-50">
              <TrendingUp className="w-4 h-4" />{mlLoading ? 'Predicting...' : 'Run ML Prediction'}
            </button>
          </div>
        </div>
        {mlError && <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"><AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />{mlError}</div>}
        {mlNote && <div role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800">{mlNote}</div>}
        {mlPrediction && (
          <div className="bg-stone-50 rounded-lg p-4" data-testid="ml-result">
            <table className="w-full text-sm" aria-label="Rate-based estimate compared with ML prediction">
              <thead><tr className="text-left text-stone-500 border-b border-stone-200"><th className="py-1.5 pr-3">Cost part</th><th className="py-1.5 pr-3 text-right">Rate-based (quantity × rate)</th><th className="py-1.5 pr-3 text-right">ML (experimental)</th><th className="py-1.5 pr-3 text-right">Difference</th><th className="py-1.5 text-right">% vs rate-based</th></tr></thead>
              <tbody>
                {([['Materials', totals.materialCost, mlPrediction.predicted_material_cost], ['Labour', totals.labourCost, mlPrediction.predicted_labour_cost], ['Other', totals.otherCost, mlPrediction.predicted_other_cost]] as const).map(([n, r, m]) => (
                  <tr key={n} className="border-b border-stone-100"><td className="py-1.5 pr-3 text-stone-700">{n}</td><td className="py-1.5 pr-3 text-right">{formatCurrency(r)}</td><td className="py-1.5 pr-3 text-right">{formatCurrency(m)}</td><td className="py-1.5 pr-3 text-right">{formatCurrency(Math.abs(m - r))}</td><td className="py-1.5 text-right">{r > 0 ? `${(((m - r) / r) * 100).toFixed(0)}%` : '—'}</td></tr>
                ))}
              </tbody>
              <tfoot><tr className="font-semibold"><td className="pt-2 pr-3">Total{totals.incomplete ? ' (rate-based incomplete)' : ''}</td><td className="pt-2 pr-3 text-right">{formatCurrency(totals.totalCost)}</td><td className="pt-2 pr-3 text-right" data-testid="ml-total">{formatCurrency(mlPrediction.predicted_total_cost)}</td><td className="pt-2 pr-3 text-right">{formatCurrency(Math.abs(mlPrediction.predicted_total_cost - totals.totalCost))}</td><td className="pt-2 text-right">{totals.totalCost > 0 ? `${(((mlPrediction.predicted_total_cost - totals.totalCost) / totals.totalCost) * 100).toFixed(0)}%` : '—'}</td></tr></tfoot>
            </table>
            <p className="text-xs text-stone-500 mt-2">The ML total is the sum of its three parts. The two methods use different information (the ML model never sees your rates or quantities), so a gap is expected; it is not an error bar. See docs/ML_COMPARISON_REPORT.md.</p>
            {mlPrediction.input_warnings.map(w => <p key={w} role="alert" className="text-xs mt-2 text-amber-800">{w}</p>)}
            <p className="text-xs mt-3 text-amber-700 font-medium">{mlPrediction.notice}</p>
            <p className="text-xs text-stone-500 mt-1">Model {mlPrediction.model_name} {mlPrediction.model_version} · {describeTrainingRows(mlPrediction)}{mlPrediction.metrics ? ` · test MAE ₹${Math.round(mlPrediction.metrics.mae).toLocaleString('en-IN')}, R² ${mlPrediction.metrics.r2.toFixed(3)} on ${mlPrediction.metrics.test_rows} held-out rows${mlPrediction.real_rows === 0 ? ' of the SYNTHETIC data (this is not real-world accuracy)' : ''}` : ''}</p>
          </div>
        )}
      </div>

      <div className="bg-amber-50 border border-amber-200 rounded-lg p-4">
        <p className="text-sm text-amber-800">
          This is an approximate estimate and not a final construction quotation. Actual costs may vary
          based on location, material quality, labour availability, and site conditions.
        </p>
      </div>
    </div>
  );
}
