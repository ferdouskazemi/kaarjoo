/**
 * College job portals for the user to open in the browser (ADR 0002, Phase 5).
 */

// California community college district portals that forbid automated reading (PeopleAdmin,
// NEOGOV/SchoolJobs, Cornerstone): listed for the user to open in the browser, never read.

export interface BrowseOnlyPortal {
  name: string;
  url: string;
  platform: 'PeopleAdmin' | 'NEOGOV' | 'Cornerstone' | 'EdJoin';
}

export const CA_COLLEGE_PORTALS_TO_BROWSE: BrowseOnlyPortal[] = [
  { name: 'San Diego Community College District', url: 'https://sdccdjobs.com', platform: 'PeopleAdmin' },
  { name: 'Contra Costa Community College District', url: 'https://www.4cdcareers.net', platform: 'PeopleAdmin' },
  { name: 'Mt. San Antonio College', url: 'https://hrjobs.mtsac.edu', platform: 'PeopleAdmin' },
  { name: 'Riverside Community College District', url: 'https://jobs.rccd.edu', platform: 'PeopleAdmin' },
  { name: 'North Orange County CCD (Cypress, Fullerton)', url: 'https://nocccd.peopleadmin.com', platform: 'PeopleAdmin' },
  { name: 'West Valley-Mission CCD', url: 'https://wvm.peopleadmin.com', platform: 'PeopleAdmin' },
  { name: 'Chabot-Las Positas CCD', url: 'https://clpccd.peopleadmin.com', platform: 'PeopleAdmin' },
  { name: 'State Center CCD', url: 'https://scccd.peopleadmin.com', platform: 'PeopleAdmin' },
  { name: 'Palomar College', url: 'https://palomar.peopleadmin.com', platform: 'PeopleAdmin' },
  { name: 'Yosemite CCD', url: 'https://yosemite.peopleadmin.com', platform: 'PeopleAdmin' },
  { name: 'Yuba CCD', url: 'https://yccd.peopleadmin.com', platform: 'PeopleAdmin' },
  { name: 'Los Rios CCD', url: 'https://www.schooljobs.com/careers/losriosccd', platform: 'NEOGOV' },
  { name: 'South Orange County CCD', url: 'https://www.schooljobs.com/careers/socccd', platform: 'NEOGOV' },
  { name: 'Peralta CCD', url: 'https://www.schooljobs.com/careers/peralta', platform: 'NEOGOV' },
  { name: 'Kern CCD', url: 'https://www.schooljobs.com/careers/kccd', platform: 'NEOGOV' },
  { name: 'Santa Monica College', url: 'https://www.schooljobs.com/careers/smcacademic', platform: 'NEOGOV' },
  { name: 'Chaffey College', url: 'https://www.governmentjobs.com/careers/chaffey', platform: 'NEOGOV' },
  { name: 'Los Angeles Community College District', url: 'https://laccd.csod.com', platform: 'Cornerstone' },
  { name: 'EdJoin (California education jobs)', url: 'https://www.edjoin.org', platform: 'EdJoin' },
];
