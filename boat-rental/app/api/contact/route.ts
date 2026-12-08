import { NextRequest, NextResponse } from 'next/server';

interface GlobalWithSubmissions {
  submissions?: unknown[];
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    console.log('New contact inquiry:', body);

    const globalObj = global as unknown as GlobalWithSubmissions;
    if (!globalObj.submissions) {
      globalObj.submissions = [];
    }
    globalObj.submissions.push({
      ...body,
      timestamp: new Date().toISOString(),
    });

    return NextResponse.json(
      { success: true, message: 'Inquiry received' },
      { status: 200 }
    );
  } catch (error) {
    console.error('Error processing contact form:', error);
    return NextResponse.json(
      { error: 'Failed to process inquiry' },
      { status: 500 }
    );
  }
}
