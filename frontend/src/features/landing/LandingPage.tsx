import { DepartmentsSection } from './DepartmentsSection';
import { FeaturesSection } from './FeaturesSection';
import { HeroSection } from './HeroSection';
import { HowItWorksSection } from './HowItWorksSection';
import { LandingFooter } from './LandingFooter';
import { LandingNavbar } from './LandingNavbar';

export function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background text-text-primary">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <LandingNavbar />

      <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
        <HeroSection />
        <FeaturesSection />
        <HowItWorksSection />
        <DepartmentsSection />
      </main>

      <LandingFooter />
    </div>
  );
}
