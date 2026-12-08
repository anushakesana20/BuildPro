import {
  Building2,
  Wallet,
  LayoutGrid,
  Maximize,
  Box,
  Calculator,
  Package,
  RefreshCw,
  Layers,
  ShieldCheck,
} from 'lucide-react';

export default function About() {
  const benefits = [
    {
      icon: Wallet,
      title: 'Affordable Initial Planning',
      desc: 'Explore an initial house-plan concept before spending money on professional design services.',
    },
    {
      icon: LayoutGrid,
      title: 'Customized Floor Plans',
      desc: 'Generate a floor-plan concept based on your actual plot dimensions, house type, rooms, floors, and requirements.',
    },
    {
      icon: Maximize,
      title: 'Better Space Utilization',
      desc: 'Understand how your available plot area can be organized efficiently before construction begins.',
    },
    {
      icon: Box,
      title: '2D & 3D Visualization',
      desc: 'Understand your proposed house through an architectural-style 2D floor plan and a matching 3D visualization.',
    },
    {
      icon: Calculator,
      title: 'Cost Estimation',
      desc: 'Get an estimated construction cost based on the selected house type and project requirements.',
    },
    {
      icon: Package,
      title: 'Material & Labour Estimation',
      desc: 'See estimated quantities and costs for major construction materials and labour requirements.',
    },
    {
      icon: RefreshCw,
      title: 'Explore Multiple Designs',
      desc: 'Compare different house types and design concepts before making final decisions.',
    },
    {
      icon: Layers,
      title: 'Everything in One Platform',
      desc: 'Bring planning, visualization, material estimation, labour estimation, and cost estimation together in one place.',
    },
  ];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
      {/* Header */}
      <div className="text-center mb-10">
        <div className="w-16 h-16 bg-amber-600 rounded-2xl flex items-center justify-center mx-auto mb-4">
          <Building2 className="w-8 h-8 text-white" />
        </div>
        <h1 className="text-3xl font-bold text-stone-900">Benefits of Using BuildPro</h1>
        <p className="mt-3 text-stone-600 max-w-2xl mx-auto">
          Traditionally, planning a house means approaching a civil engineer or architect for an initial
          floor-plan concept — often with design and consultation charges. BuildPro lets you create and
          explore an initial customized house-planning concept based on your own plot measurements and
          requirements before approaching a professional.
        </p>
      </div>

      {/* Benefits grid */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5 mb-10">
        {benefits.map((b) => {
          const Icon = b.icon;
          return (
            <div
              key={b.title}
              className="group bg-white rounded-xl p-5 border border-stone-200 hover:border-amber-300 hover:shadow-md transition-all duration-200"
            >
              <div className="w-11 h-11 bg-amber-100 rounded-lg flex items-center justify-center mb-3 group-hover:bg-amber-600 transition-colors duration-200">
                <Icon className="w-6 h-6 text-amber-600 group-hover:text-white transition-colors duration-200" />
              </div>
              <h2 className="font-semibold text-stone-900 text-sm mb-1">{b.title}</h2>
              <p className="text-xs text-stone-600 leading-relaxed">{b.desc}</p>
            </div>
          );
        })}
      </div>

      {/* Disclaimer */}
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-5 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
        <p className="text-sm text-amber-800">
          BuildPro is an initial planning, visualization, and estimation platform. It does not replace
          civil engineers or architects. Final construction drawings, structural designs, and all
          construction decisions should still be verified by qualified professionals and local authorities.
        </p>
      </div>
    </div>
  );
}
