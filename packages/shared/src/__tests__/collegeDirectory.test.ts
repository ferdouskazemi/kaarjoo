import { describe, expect, it } from 'vitest';
import { CollegeDirectory, distanceFromHome, institutionTag, loadCollegeDirectory, normCollegeName, usStateOf } from '../academic/collegeDirectory.js';

// Made-up institutions in the bundled format.
const TSV = [
  ['1', 'Example Valley College', 'EVC | Valley', 'Pasadena', 'CA', '91106', '34.1446', '-118.1182', '1', 'c', 'examplevalley.edu'],
  ['2', 'University of Example-Los Angeles', 'UELA', 'Los Angeles', 'CA', '90095', '34.0718', '-118.4422', '1', 'r', 'uela.edu,mail.uela.edu'],
  ['3', 'Columbia Example College', '', 'Columbia', 'MO', '65216', '38.9517', '-92.3341', '2', 't', 'cec-mo.edu'],
  ['4', 'Columbia Example College', '', 'Chicago', 'IL', '60605', '41.8740', '-87.6250', '2', 't', 'cec-il.edu'],
].map((r) => r.join('\t')).join('\n');

describe('college directory', () => {
  const dir = CollegeDirectory.fromTsv(TSV);

  it('finds the institution by name, alias or web address, using the state for shared names', () => {
    expect(dir.find('University of Example, Los Angeles')?.id).toBe('2');
    expect(dir.find('UELA')?.id).toBe('2');
    expect(dir.find('The Example Valley College')?.id).toBe('1');
    expect(dir.find('Biology Department, Example Valley College')?.id).toBe('1');
    expect(dir.find('Columbia Example College')).toBeUndefined();
    expect(dir.find('Columbia Example College', 'IL')?.id).toBe('4');
    expect(dir.fromHost('jobs.examplevalley.edu')?.id).toBe('1');
    expect(dir.fromHost('www.mail.uela.edu')?.id).toBe('2');
    expect(dir.fromHost('example.com')).toBeUndefined();
    expect(dir.forJob({ company: 'Columbia Example College', location: 'Columbia, MO' })?.id).toBe('3');
    expect(dir.forJob({ company: 'Faculty Pool', urls: ['https://apply.examplevalley.edu/jobs/1'] })?.id).toBe('1');
    expect(dir.colleges[0].kind).toBe('community_college');
    expect(dir.colleges[1].kind).toBe('research_university');
  });

  it('places home from a ZIP code and measures distance and drive time', () => {
    expect(dir.homeFromZip('91106')).toMatchObject({ exact: true, label: 'ZIP 91106' });
    expect(dir.homeFromZip('91199')).toMatchObject({ exact: false, label: 'ZIP 911xx' });
    expect(dir.homeFromZip('91001')).toBeNull();
    expect(dir.homeFromZip('99999')).toBeNull();
    expect(dir.homeFromZip('abc')).toBeNull();
    const d = distanceFromHome({ lat: 34.1446, lon: -118.1182 }, { lat: 34.0718, lon: -118.4422 }, 30);
    expect(d.miles).toBeGreaterThan(18);
    expect(d.miles).toBeLessThan(20);
    expect(d.minutes).toBeGreaterThan(45);
  });

  it('searches by words of the name, alias or city', () => {
    expect(dir.search('valley').map((c) => c.id)).toEqual(['1']);
    expect(dir.search('columbia college').map((c) => c.id).sort()).toEqual(['3', '4']);
    expect(dir.search('chicago').map((c) => c.id)).toEqual(['4']);
    expect(dir.search('')).toEqual([]);
  });

  it('reads US states from locations and names alike', () => {
    expect(usStateOf('Pasadena, CA')).toBe('CA');
    expect(usStateOf('Austin, Texas, United States')).toBe('TX');
    expect(usStateOf('Remote')).toBeNull();
    expect(normCollegeName('The University of Example – Main Campus')).toBe('university of example');
    expect(normCollegeName('Example A&M University')).toBe('example a and m university');
  });
});

describe('the bundled directory', () => {
  it('holds the US degree-granting institutions with coordinates and kinds', async () => {
    const dir = await loadCollegeDirectory();
    expect(dir.colleges.length).toBeGreaterThan(3500);
    expect(dir.colleges.every((c) => Number.isFinite(c.lat) && Number.isFinite(c.lon) && /^[A-Z]{2}$/.test(c.state))).toBe(true);
    const kinds = new Set(dir.colleges.map((c) => c.kind));
    expect([...kinds].sort()).toEqual(['community_college', 'research_university', 'teaching_college']);
    expect(dir.find('University of California, Los Angeles')?.state).toBe('CA');
    expect(dir.find('California State University, Long Beach')?.city).toBe('Long Beach');
    expect(dir.find('Pasadena City College')?.kind).toBe('community_college');
    expect(dir.fromHost('jobs.ucla.edu')?.name).toBe('University of California-Los Angeles');
  });
});

describe('the full list: short names, districts, territories and tags', () => {
  it('finds institutions by the short names job boards use', async () => {
    const dir = await loadCollegeDirectory();
    expect(dir.forJob({ company: 'CSU Chico', location: 'Chico, CA' })?.name).toBe('California State University-Chico');
    expect(dir.forJob({ company: 'CSU Humboldt', location: 'Humboldt, CA' })?.name).toBe('California State Polytechnic University-Humboldt');
    expect(dir.forJob({ company: 'CSU San Diego', location: 'San Diego, CA' })?.name).toBe('San Diego State University');
    expect(dir.forJob({ company: 'UC Davis', location: 'Davis, CA' })?.name).toBe('University of California-Davis');
    expect(dir.forJob({ company: 'San José State University', location: 'San José' })?.state).toBe('CA');
    expect(dir.forJob({ company: 'Miami University', location: 'Oxford' })?.state).toBe('OH');
    expect(dir.find('CSU Cal Poly - San Luis Obispo Campus')?.name).toBe('California Polytechnic State University-San Luis Obispo');
    expect(dir.find('Austin Community College')?.state).toBe('TX');
    expect(dir.placeOf('Bakersfield')).not.toBeNull();
    expect(dir.placeOf('92020')).not.toBeNull();
    expect(dir.placeOf('Portland')).toBeNull();
  });

  it('places a community college district at its college in the posting city, or its office', async () => {
    const dir = await loadCollegeDirectory();
    expect(dir.districtColleges('Los Angeles Community College District').length).toBeGreaterThanOrEqual(8);
    const la = dir.forJob({ company: 'Los Angeles Community College District', location: 'Wilmington, CA' });
    expect(la?.name).toBe('Los Angeles Harbor College');
    expect(dir.forJob({ company: 'Contra Costa Community College District', location: 'California' })?.state).toBe('CA');
    expect(dir.placeOf('El Cajon, California')).not.toBeNull();
    expect(dir.placeOf('Remote')).toBeNull();
  });

  it('includes the US territories', async () => {
    const dir = await loadCollegeDirectory();
    expect(dir.colleges.filter((c) => c.state === 'PR').length).toBeGreaterThan(70);
    expect(dir.colleges.some((c) => c.state === 'GU')).toBe(true);
    expect(dir.colleges.length).toBeGreaterThanOrEqual(4059);
  });

  it('tags every employer: from the list when known, else from its name', async () => {
    const dir = await loadCollegeDirectory();
    expect(institutionTag('Pasadena City College', dir.find('Pasadena City College'))).toBe('community_college');
    expect(institutionTag('UC Davis', dir.forJob({ company: 'UC Davis', location: 'Davis, CA' }))).toBe('research_university');
    expect(institutionTag('Example Valley Community College District')).toBe('community_college');
    expect(institutionTag('Example State University')).toBe('university');
    expect(institutionTag('Example Institute of Technology')).toBe('institute');
    expect(institutionTag('Example Liberal Arts College')).toBe('college');
  });
});
