import { Link } from 'react-router-dom';
import { ArrowRight, Play, Ruler, Home as HomeIcon, LayoutGrid, Box, Calculator, Save, Building2, HardHat, Package } from 'lucide-react';
import { useProject } from '@/context/ProjectContext';
import { DEMO_PROJECTS } from '@/data/constants';

const workflowSteps = [
  { num: 1, title: 'Enter Plot', desc: 'Enter your land measurements.', icon: Ruler },
  { num: 2, title: 'Choose House', desc: 'Select a suitable house type.', icon: HomeIcon },
  { num: 3, title: 'Generate Plan', desc: 'Create a customized floor plan.', icon: LayoutGrid },
  { num: 4, title: 'View in 3D', desc: 'Explore the exterior and interior.', icon: Box },
  { num: 5, title: 'Estimate Cost', desc: 'Calculate materials, labour and cost.', icon: Calculator },
  { num: 6, title: 'Save Project', desc: 'Keep the complete project for later.', icon: Save },
];

export default function Home() {
  const { loadProject } = useProject();

  const handleDemo = () => {
    const demo = DEMO_PROJECTS[1]; // 40x60 3BHK 2 floors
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
        exteriorStyle: 'modern',
        wallFinish: 'paint',
        roofStyle: 'flat',
        windowStyle: 'standard',
        wallColor: '#e8e8e8',
      },
      status: 'planning',
    });
    // loadProject() already generates the plans from this project's own data
  };

  return (
    <div>
      {/* Hero */}
      <section className="relative bg-gradient-to-br from-stone-100 via-amber-50 to-stone-100 overflow-hidden">
        <div className="absolute inset-0 opacity-10" style={{
          backgroundImage: 'url(https://images.pexels.com/photos/7031581/pexels-photo-7031581.jpeg?auto=compress&cs=tinysrgb&h=900&w=1600)',
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }} />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-24">
          <div className="grid lg:grid-cols-2 gap-12 items-center">
            <div>
              <h1 className="text-4xl lg:text-5xl font-bold text-stone-900 leading-tight">
                Plan Your Dream Home Smarter
              </h1>
              <p className="mt-4 text-lg text-stone-600 leading-relaxed">
                From plot measurements to floor plans, 3D visualization and construction estimates —
                BuildPro brings your project into one place.
              </p>
              <div className="mt-8 flex flex-wrap gap-4">
                <Link
                  to="/plan"
                  className="inline-flex items-center gap-2 bg-amber-600 hover:bg-amber-700 text-white font-medium px-6 py-3 rounded-lg transition-colors shadow-md"
                >
                  Start Planning
                  <ArrowRight className="w-5 h-5" />
                </Link>
                <button
                  onClick={handleDemo}
                  className="inline-flex items-center gap-2 bg-white hover:bg-stone-50 text-stone-700 font-medium px-6 py-3 rounded-lg transition-colors border border-stone-300 shadow-sm"
                >
                  <Play className="w-5 h-5" />
                  View Demo
                </button>
              </div>
            </div>
            <div className="relative">
              <div className="rounded-2xl overflow-hidden shadow-2xl border border-stone-200">
                <img
                  src="https://images.pexels.com/photos/7031581/pexels-photo-7031581.jpeg?auto=compress&cs=tinysrgb&h=600&w=900"
                  alt="Modern house"
                  className="w-full h-[400px] object-cover"
                />
              </div>
              <div className="absolute -bottom-6 -left-6 bg-white rounded-xl shadow-lg p-4 border border-stone-200 hidden sm:block">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-amber-100 rounded-lg flex items-center justify-center">
                    <Building2 className="w-6 h-6 text-amber-600" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-stone-900">9+</p>
                    <p className="text-xs text-stone-500">House Types</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Workflow */}
      <section className="py-16 lg:py-20 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-bold text-stone-900">How BuildPro Works</h2>
            <p className="mt-2 text-stone-600">From land to finished plan in six clear steps</p>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {workflowSteps.map(step => {
              const Icon = step.icon;
              return (
                <div key={step.num} className="relative bg-stone-50 rounded-xl p-6 border border-stone-200 hover:shadow-md transition-shadow">
                  <div className="flex items-start gap-4">
                    <div className="w-12 h-12 bg-amber-600 rounded-lg flex items-center justify-center shrink-0">
                      <Icon className="w-6 h-6 text-white" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-amber-600">STEP {step.num}</span>
                      </div>
                      <h3 className="text-lg font-semibold text-stone-900 mt-1">{step.title}</h3>
                      <p className="text-sm text-stone-600 mt-1">{step.desc}</p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Features */}
      <section className="py-16 bg-stone-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-bold text-stone-900">Everything You Need to Plan Construction</h2>
            <p className="mt-2 text-stone-600">A complete toolkit for homeowners and small contractors</p>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="bg-white rounded-xl p-6 border border-stone-200">
              <LayoutGrid className="w-8 h-8 text-amber-600 mb-3" />
              <h3 className="font-semibold text-stone-900">2D Floor Plans</h3>
              <p className="text-sm text-stone-600 mt-1">Geometry-based floor plan generation with doors, windows, and furniture symbols.</p>
            </div>
            <div className="bg-white rounded-xl p-6 border border-stone-200">
              <Box className="w-8 h-8 text-amber-600 mb-3" />
              <h3 className="font-semibold text-stone-900">3D Visualization</h3>
              <p className="text-sm text-stone-600 mt-1">Exterior and interior 3D models that match your floor plan and plot dimensions.</p>
            </div>
            <div className="bg-white rounded-xl p-6 border border-stone-200">
              <Package className="w-8 h-8 text-amber-600 mb-3" />
              <h3 className="font-semibold text-stone-900">Material Estimation</h3>
              <p className="text-sm text-stone-600 mt-1">Calculate cement, sand, bricks, steel, paint and more based on built-up area.</p>
            </div>
            <div className="bg-white rounded-xl p-6 border border-stone-200">
              <HardHat className="w-8 h-8 text-amber-600 mb-3" />
              <h3 className="font-semibold text-stone-900">Labour Directory</h3>
              <p className="text-sm text-stone-600 mt-1">Browse masons, electricians, plumbers, painters and carpenters in your area.</p>
            </div>
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-16 bg-amber-600">
        <div className="max-w-4xl mx-auto text-center px-4">
          <h2 className="text-3xl font-bold text-white">Ready to start planning?</h2>
          <p className="mt-2 text-amber-100">Enter your plot details and generate a customized house plan in minutes.</p>
          <Link
            to="/plan"
            className="mt-6 inline-flex items-center gap-2 bg-white text-amber-700 font-medium px-6 py-3 rounded-lg hover:bg-amber-50 transition-colors shadow-md"
          >
            Start Planning
            <ArrowRight className="w-5 h-5" />
          </Link>
        </div>
      </section>
    </div>
  );
}
