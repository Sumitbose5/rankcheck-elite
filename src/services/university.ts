import axios from 'axios';

// Helper to convert typical user inputs into University parameters
export function getRomanSemester(sem: string | number): string {
  const mapping: Record<string, string> = {
    '1': 'I', '2': 'II', '3': 'III', '4': 'IV', '5': 'V', '6': 'VI', '7': 'VII', '8': 'VIII'
  };
  const cleanInput = sem.toString().toLowerCase().replace('sem-', '').trim();
  return mapping[cleanInput] || cleanInput.toUpperCase();
}

// Standardized GPA Calculator
// GPA scale: 500 marks = 10.0 GPA (formula: totalMarks / 50 = GPA)
export function calculateGPA(totalMarks: number): number {
  return Number((totalMarks / 50).toFixed(2));
}

export interface ParsedMarks {
  rollNumber: string;
  name: string;
  semester: number;
  totalMarks: number;
  percentage: number;
  gpa: number;
  subjects: Array<{ name: string; marks: number }>;
}

export async function fetchStudentMarks(rollNo: string, semNum: number): Promise<ParsedMarks | null> {
  const romanSem = getRomanSemester(semNum);
  const url = `https://www.kuuniv.in/result/fetch/result/allcourse?course=FYUGP&rollno=${rollNo}&semester=${romanSem}&stream=nep`;

  try {
    const response = await axios.get(url);
    const data = response.data?.result?.[0];

    if (!data) return null;

    const subjects: Array<{ name: string; marks: number }> = [];
    let calculatedTotal = 0; // Initialize our local accumulator
    
    // Dynamically look for keys like 'tot1', 'tot2', etc.
    // Break the loop when tot{i} key is not present
    for (let i = 1; i <= 10; i++) {
      const subjectKey = `cores${semNum}p${i}`;
      const marksKey = `tot${i}`;
      
      // Break if tot{i} key doesn't exist
      if (!data[marksKey]) {
        break;
      }
      
      if (data[subjectKey]) {
        const marksValue = parseInt(data[marksKey], 10) || 0;
        
        subjects.push({
          name: data[subjectKey],
          marks: marksValue
        });

        // Add the subject marks directly to our running total
        calculatedTotal += marksValue;
      }
    }

    // Calculate percentage based on total marks (always out of 500)
    const totalPossibleMarks = 500;
    const percentage = (calculatedTotal / totalPossibleMarks) * 100;

    return {
      rollNumber: data.rollno,
      name: data.sname,
      semester: semNum,
      totalMarks: calculatedTotal, // Using the accumulated total here
      percentage: Math.round(percentage * 100) / 100, // Round to 2 decimal places
      gpa: calculateGPA(calculatedTotal), // Use standardized GPA calculator
      subjects
    };
  } catch (error) {
    console.error(`Error fetching data for roll ${rollNo}:`, error);
    return null;
  }
}