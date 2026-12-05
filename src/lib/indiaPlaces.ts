// India's states and union territories with their Tier 1, 2 and 3 cities, for the State → City
// picker (CRM corrections, item 6). A city that isn't listed is typed in with "Other".
// The same file is in every portal; keep the copies identical.

export const INDIA_PLACES: Record<string, string[]> = {
  'Andaman and Nicobar Islands': ['Port Blair'],
  'Andhra Pradesh': ['Amaravati', 'Anantapur', 'Bhimavaram', 'Chittoor', 'Eluru', 'Guntur', 'Hindupur', 'Kadapa', 'Kakinada', 'Kurnool', 'Machilipatnam', 'Nellore', 'Ongole', 'Proddatur', 'Rajahmundry', 'Srikakulam', 'Tenali', 'Tirupati', 'Vijayawada', 'Visakhapatnam', 'Vizianagaram'],
  'Arunachal Pradesh': ['Itanagar', 'Naharlagun', 'Pasighat', 'Tawang'],
  Assam: ['Bongaigaon', 'Dhubri', 'Dibrugarh', 'Diphu', 'Guwahati', 'Jorhat', 'Nagaon', 'Silchar', 'Tezpur', 'Tinsukia'],
  Bihar: ['Arrah', 'Begusarai', 'Bhagalpur', 'Bihar Sharif', 'Chhapra', 'Darbhanga', 'Gaya', 'Hajipur', 'Katihar', 'Motihari', 'Munger', 'Muzaffarpur', 'Patna', 'Purnia', 'Sasaram'],
  Chandigarh: ['Chandigarh'],
  Chhattisgarh: ['Ambikapur', 'Bhilai', 'Bilaspur', 'Durg', 'Jagdalpur', 'Korba', 'Nava Raipur', 'Raigarh', 'Raipur', 'Rajnandgaon'],
  'Dadra and Nagar Haveli and Daman and Diu': ['Daman', 'Diu', 'Silvassa'],
  Delhi: ['Delhi', 'New Delhi'],
  Goa: ['Mapusa', 'Margao', 'Panaji', 'Ponda', 'Vasco da Gama'],
  Gujarat: ['Ahmedabad', 'Anand', 'Bharuch', 'Bhavnagar', 'Bhuj', 'Gandhidham', 'Gandhinagar', 'Jamnagar', 'Junagadh', 'Mehsana', 'Morbi', 'Nadiad', 'Navsari', 'Porbandar', 'Rajkot', 'Surat', 'Surendranagar', 'Vadodara', 'Valsad', 'Vapi'],
  Haryana: ['Ambala', 'Bahadurgarh', 'Bhiwani', 'Faridabad', 'Gurugram', 'Hisar', 'Jind', 'Kaithal', 'Kalka', 'Karnal', 'Kurukshetra', 'Palwal', 'Panchkula', 'Panipat', 'Pinjore', 'Rewari', 'Rohtak', 'Sirsa', 'Sonipat', 'Yamunanagar'],
  'Himachal Pradesh': ['Baddi', 'Bilaspur', 'Chamba', 'Dharamshala', 'Hamirpur', 'Kullu', 'Manali', 'Mandi', 'Nahan', 'Palampur', 'Shimla', 'Solan', 'Una'],
  'Jammu and Kashmir': ['Anantnag', 'Baramulla', 'Jammu', 'Kathua', 'Sopore', 'Srinagar', 'Udhampur'],
  Jharkhand: ['Bokaro Steel City', 'Deoghar', 'Dhanbad', 'Dumka', 'Giridih', 'Hazaribagh', 'Jamshedpur', 'Ramgarh', 'Ranchi'],
  Karnataka: ['Ballari', 'Belagavi', 'Bengaluru', 'Bidar', 'Chikkamagaluru', 'Chitradurga', 'Davanagere', 'Dharwad', 'Hassan', 'Hosapete', 'Hubballi', 'Kalaburagi', 'Kolar', 'Mandya', 'Mangaluru', 'Mysuru', 'Raichur', 'Shivamogga', 'Tumakuru', 'Udupi', 'Vijayapura'],
  Kerala: ['Alappuzha', 'Idukki', 'Kalpetta', 'Kannur', 'Kasaragod', 'Kochi', 'Kollam', 'Kottayam', 'Kozhikode', 'Malappuram', 'Palakkad', 'Pathanamthitta', 'Thiruvananthapuram', 'Thrissur'],
  Ladakh: ['Kargil', 'Leh'],
  Lakshadweep: ['Kavaratti'],
  'Madhya Pradesh': ['Bhind', 'Bhopal', 'Burhanpur', 'Chhindwara', 'Dewas', 'Guna', 'Gwalior', 'Indore', 'Jabalpur', 'Katni', 'Khandwa', 'Morena', 'Ratlam', 'Rewa', 'Sagar', 'Satna', 'Shivpuri', 'Singrauli', 'Ujjain', 'Vidisha'],
  Maharashtra: ['Ahmednagar', 'Akola', 'Amravati', 'Chandrapur', 'Chhatrapati Sambhajinagar', 'Dhule', 'Jalgaon', 'Kalyan-Dombivli', 'Kolhapur', 'Latur', 'Lonavala', 'Mira-Bhayandar', 'Mumbai', 'Nagpur', 'Nanded', 'Nashik', 'Navi Mumbai', 'Panvel', 'Parbhani', 'Pimpri-Chinchwad', 'Pune', 'Ratnagiri', 'Sangli', 'Satara', 'Solapur', 'Thane', 'Vasai-Virar', 'Wardha'],
  Manipur: ['Churachandpur', 'Imphal', 'Thoubal'],
  Meghalaya: ['Jowai', 'Shillong', 'Tura'],
  Mizoram: ['Aizawl', 'Champhai', 'Lunglei'],
  Nagaland: ['Dimapur', 'Kohima', 'Mokokchung'],
  Odisha: ['Angul', 'Balasore', 'Baripada', 'Berhampur', 'Bhadrak', 'Bhubaneswar', 'Cuttack', 'Jeypore', 'Jharsuguda', 'Puri', 'Rourkela', 'Sambalpur'],
  Puducherry: ['Karaikal', 'Mahe', 'Puducherry', 'Yanam'],
  Punjab: ['Abohar', 'Amritsar', 'Banur', 'Barnala', 'Batala', 'Bathinda', 'Dera Bassi', 'Fazilka', 'Firozpur', 'Hoshiarpur', 'Jalandhar', 'Kapurthala', 'Khanna', 'Kharar', 'Landran', 'Ludhiana', 'Malerkotla', 'Moga', 'Mohali', 'Mullanpur', 'Muktsar', 'New Chandigarh', 'Pathankot', 'Patiala', 'Phagwara', 'Rajpura', 'Sangrur', 'Zirakpur'],
  Rajasthan: ['Ajmer', 'Alwar', 'Barmer', 'Beawar', 'Bharatpur', 'Bhilwara', 'Bhiwadi', 'Bikaner', 'Chittorgarh', 'Hanumangarh', 'Jaipur', 'Jaisalmer', 'Jhunjhunu', 'Jodhpur', 'Kishangarh', 'Kota', 'Mount Abu', 'Pali', 'Sikar', 'Sri Ganganagar', 'Tonk', 'Udaipur'],
  Sikkim: ['Gangtok', 'Namchi'],
  'Tamil Nadu': ['Chennai', 'Coimbatore', 'Cuddalore', 'Dindigul', 'Erode', 'Hosur', 'Kanchipuram', 'Karur', 'Kumbakonam', 'Madurai', 'Nagercoil', 'Ooty', 'Pollachi', 'Salem', 'Sivakasi', 'Thanjavur', 'Thoothukudi', 'Tiruchirappalli', 'Tirunelveli', 'Tiruppur', 'Tiruvannamalai', 'Vellore'],
  Telangana: ['Adilabad', 'Hanamkonda', 'Hyderabad', 'Jagtial', 'Kamareddy', 'Karimnagar', 'Khammam', 'Kothagudem', 'Mahbubnagar', 'Mancherial', 'Medak', 'Miryalaguda', 'Nalgonda', 'Nizamabad', 'Ramagundam', 'Sangareddy', 'Secunderabad', 'Shamshabad', 'Siddipet', 'Suryapet', 'Warangal'],
  Tripura: ['Agartala', 'Dharmanagar', 'Udaipur'],
  'Uttar Pradesh': ['Agra', 'Aligarh', 'Amroha', 'Ayodhya', 'Azamgarh', 'Bahraich', 'Ballia', 'Banda', 'Barabanki', 'Bareilly', 'Basti', 'Bulandshahr', 'Deoria', 'Etawah', 'Farrukhabad', 'Fatehpur', 'Firozabad', 'Ghaziabad', 'Gonda', 'Gorakhpur', 'Greater Noida', 'Hapur', 'Hardoi', 'Hathras', 'Jaunpur', 'Jhansi', 'Kanpur', 'Lakhimpur', 'Lucknow', 'Mathura', 'Meerut', 'Mirzapur', 'Moradabad', 'Muzaffarnagar', 'Noida', 'Orai', 'Pilibhit', 'Prayagraj', 'Raebareli', 'Rampur', 'Saharanpur', 'Sambhal', 'Shahjahanpur', 'Sitapur', 'Sultanpur', 'Unnao', 'Varanasi', 'Vrindavan'],
  Uttarakhand: ['Almora', 'Dehradun', 'Haldwani', 'Haridwar', 'Kashipur', 'Kotdwar', 'Mussoorie', 'Nainital', 'Rishikesh', 'Roorkee', 'Rudrapur'],
  'West Bengal': ['Asansol', 'Baharampur', 'Bally', 'Barasat', 'Bardhaman', 'Bhatpara', 'Bidhannagar', 'Bolpur', 'Cooch Behar', 'Darjeeling', 'Durgapur', 'Haldia', 'Howrah', 'Jalpaiguri', 'Kharagpur', 'Kolkata', 'Krishnanagar', 'Malda', 'New Town', 'Siliguri'],
}

export const STATES = Object.keys(INDIA_PLACES)

/** The cities listed for a state (empty when the state is unknown). */
export function citiesOf(state: string): string[] {
  return INDIA_PLACES[state] ?? []
}

/** The state a listed city belongs to, when there is exactly one (for older records). */
export function stateOfCity(city: string): string {
  const name = city.trim().toLowerCase()
  if (name === 'delhi ncr') return 'Delhi'
  const states = STATES.filter(state => INDIA_PLACES[state].some(item => item.toLowerCase() === name))
  return states.length === 1 ? states[0] : ''
}
