import localFont from 'next/font/local';
import { StudentHubLanding } from '@/components/student/student-hub-landing';

const hubDisplay = localFont({
  src: [
    { path: '../fonts/LibreBaskerville-Regular.ttf', weight: '400', style: 'normal' },
    { path: '../fonts/LibreBaskerville-Bold.ttf', weight: '700', style: 'normal' },
  ],
  variable: '--font-hub-display',
  display: 'swap',
});

export const metadata = {
  title: 'Student Portal — RCE',
};

export default function StudentHomePage() {
  return (
    <div className={hubDisplay.variable}>
      <StudentHubLanding />
    </div>
  );
}
