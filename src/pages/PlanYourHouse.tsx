import { Link } from 'react-router-dom';
import { Ruler, Home as HomeIcon, LayoutGrid, Box, Calculator, ArrowRight, Play } from 'lucide-react';
import { useProject } from '@/context/ProjectContext';
import { DEMO_PROJECTS } from '@/data/constants';

const steps = [
  { num: 1, title: 'Enter Plot Details', desc: 'Input your land measurements, setbacks, and location.', path: '/plan/plot', icon: Ruler },
  { num: 2, title: 'Choose House Type', desc: 'Select from 1 BHK, 2 BHK, 3 BHK, Duplex, Villa and more.', path: '/plan/house-type', icon: HomeIcon },
  { num: 3, title: 'Customize Requirements', desc: 'Pick rooms, bedrooms, bathrooms, and Vastu preferences.', path: '/plan/requirements', icon: LayoutGrid },
  { num: 4, title: 'Generate Floor Plan', desc: 'Get a geometry-based 2D architectural floor plan.', path: '/plan/floor-plan', icon: LayoutGrid },
  { num: 5, title: 'View in 3D', desc: 'Explore the matching 3D exterior and interior.', path: '/plan/3d', icon: Box },
  { num: 6, title: 'Estimate Cost', desc: 'Calculate materials, labour, and total construction cost.', path: '/plan/cost', icon: Calculator },
];

export default function PlanYourHouse() {
  const { loadProject } = useProject();

  const loadDemo = (index: number) => {
    const demo = DEMO_PROJECTS[index];
    loadProject({
      name: demo.name,
      plot_length_ft: demo.plot_length_ft,
      plot_width_ft: demo.plot_width_ft,
      plot_area_sqft: demo.plot_length_ft * demo.plot_width_ft,
      buildable_area_sqft: (demo.plot_length_ft - 6) * (demo.plot_width_ft - 8),
      floors: demo.floors,
      house_type: demo.house_type,
      builtup_area_sqft: Math.round((demo.plot_length_ft - 6) * (demo.plot_width_ft - 8) * 0.85 * demo.floors),
      requirements: {
        bedrooms: demo.bedrooms,
        bathrooms: demo.bathrooms,
        vastu: false,
        rooms: [
          { type: 'living', label: 'Living Room', selected: true },
          { type: 'dining', label: 'Dining Room', selected: true },
          { type: 'kitchen', label: 'Kitchen', selected: true },
          { type: 'parking', label: 'Parking', selected: true },
          { type: 'utility', label: 'Utility', selected: false },
          { type: 'pooja', label: 'Pooja Room', selected: false },
          { type: 'study', label: 'Study Room', selected: false },
          { type: 'store', label: 'Store Room', selected: false },
          { type: 'balcony', label: 'Balcony', selected: false },
          { type: 'family', label: 'Family Room', selected: false },
          { type: 'guest', label: 'Guest Room', selected: false },
        ],
      },
      vastu_enabled: false,
      style_preferences: {
        exteriorStyle: 'modern', wallFinish: 'paint', roofStyle: 'flat',
        windowStyle: 'standard', wallColor: '#e8e8e8',
      },
      status: 'planning',
    });
    // loadProject() already generates the plans from this project's own data
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="text-center mb-10">
        <h1 className="text-3xl font-bold text-stone-900">Plan Your House</h1>
        <p className="mt-2 text-stone-600">Follow the steps below to go from plot to finished plan</p>
      </div>

      {/* Demo projects */}
      <div className="mb-10">
        <div className="flex items-center gap-2 mb-4">
          <Play className="w-5 h-5 text-amber-600" />
          <h2 className="text-xl font-semibold text-stone-900">Try a Demo Project</h2>
        </div>
        <div className="grid sm:grid-cols-3 gap-4">
          {DEMO_PROJECTS.map((demo, i) => (
            <button
              key={i}
              onClick={() => loadDemo(i)}
              className="text-left bg-white rounded-xl p-5 border border-stone-200 hover:border-amber-300 hover:shadow-md transition-all"
            >
              <p className="font-semibold text-stone-900">{demo.name}</p>
              <p className="text-sm text-stone-600 mt-1">
                {demo.plot_length_ft} × {demo.plot_width_ft} ft · {demo.house_type} · {demo.floors} floor{demo.floors > 1 ? 's' : ''}
              </p>
            </button>
          ))}
        </div>
      </div>

      {/* Steps */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {steps.map(step => {
          const Icon = step.icon;
          return (
            <Link
              key={step.num}
              to={step.path}
              className="group bg-white rounded-xl p-6 border border-stone-200 hover:border-amber-300 hover:shadow-md transition-all"
            >
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 bg-amber-100 rounded-lg flex items-center justify-center shrink-0 group-hover:bg-amber-600 transition-colors">
                  <Icon className="w-6 h-6 text-amber-600 group-hover:text-white transition-colors" />
                </div>
                <div>
                  <span className="text-xs font-bold text-amber-600">STEP {step.num}</span>
                  <h3 className="text-lg font-semibold text-stone-900 mt-0.5">{step.title}</h3>
                  <p className="text-sm text-stone-600 mt-1">{step.desc}</p>
                  <span className="inline-flex items-center gap-1 text-sm text-amber-600 font-medium mt-2 group-hover:gap-2 transition-all">
                    Start <ArrowRight className="w-4 h-4" />
                  </span>
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
